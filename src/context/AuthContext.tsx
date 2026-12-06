import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { Profile } from "../types";
import { humanError, isSupabaseConfigured, supabase } from "../lib/supabase";
import { deleteMyAccount, fetchMyBanStatus, registerDevice, touchLastSeen } from "../lib/api";
import { detachPush, restorePush } from "../lib/push";
import { BanStatus, getDeviceId, getFingerprint, getUserAgent } from "../lib/device";
import { removeAvatarFile, uploadFile } from "../lib/upload";
import { DEMO_USER } from "../lib/mockData";

interface AuthResult {
  error?: string;
  notice?: string;
}

interface AuthContextType {
  user: Profile | null;
  /** блокировка доступа, если владелец её выдал */
  ban: BanStatus | null;
  recheckBan: () => Promise<void>;
  isLoading: boolean;
  isBooting: boolean;
  isDemoMode: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string, username: string, displayName: string) => Promise<AuthResult>;
  /** номер телефона, на который зарегистрирован аккаунт (виден только самому человеку) */
  accountPhone: string | null;
  sendPhoneCode: (phone: string) => Promise<AuthResult>;
  verifyPhoneCode: (phone: string, code: string) => Promise<AuthResult>;
  /** первый вход по номеру: сохраняет имя и username */
  completeSetup: (displayName: string, username: string) => Promise<AuthResult>;
  signInAsDemo: () => void;
  signOut: () => Promise<void>;
  /** удаляет аккаунт и все данные (требование Google Play и App Store); при успехе человек сразу выходит */
  deleteAccount: () => Promise<AuthResult>;
  /** причина, по которой нас выбросило на экран входа (например, «Сессия истекла»); null — всё в порядке */
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  updateProfile: (updates: Partial<Profile>) => Promise<void>;
  updateAvatar: (uri: string, base64?: string | null, mimeType?: string | null, file?: Blob | null) => Promise<void>;
  removeAvatar: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Без ключей Supabase приложение сразу открывается в демо-режиме.
  const [user, setUser] = useState<Profile | null>(isSupabaseConfigured ? null : DEMO_USER);
  const [isLoading, setIsLoading] = useState(false);
  const [isBooting, setIsBooting] = useState(isSupabaseConfigured);
  const [isDemoMode, setIsDemoMode] = useState(!isSupabaseConfigured);
  const [ban, setBan] = useState<BanStatus | null>(null);
  const [accountPhone, setAccountPhone] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  /** выход по кнопке «Выйти»: тогда сообщать «сессия истекла» не нужно */
  const manualSignOut = useRef(false);

  const loadProfile = useCallback(async (userId: string, attempt = 0): Promise<Profile | null> => {
    const { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (data) return data as Profile;
    // профиль создаётся триггером — при самой первой регистрации он может чуть опоздать
    if (attempt < 4) {
      await new Promise((r) => setTimeout(r, 400));
      return loadProfile(userId, attempt + 1);
    }
    return null;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!alive) return;
        if (data.session?.user) {
          setAccountPhone(data.session.user.phone ? `+${data.session.user.phone}` : null);
          const profile = await loadProfile(data.session.user.id);
          if (alive && profile) {
            setUser(profile);
            setIsDemoMode(false);
          }
        }
      } catch (err) {
        console.warn("Не удалось восстановить сессию:", err);
      } finally {
        if (alive) setIsBooting(false);
      }
    })();

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "SIGNED_OUT") {
        // вышли не сами (токен не удалось обновить, сессию закрыли на другом устройстве) — объясняем, почему экран входа
        if (userIdRef.current && !manualSignOut.current) setSessionNotice("Сессия истекла. Войдите снова — переписки сохранены.");
        manualSignOut.current = false;
        setUser(null);
        setAccountPhone(null);
        return;
      }
      if (session?.user) {
        setAccountPhone(session.user.phone ? `+${session.user.phone}` : null);
        const profile = await loadProfile(session.user.id);
        if (profile) {
          setSessionNotice(null);
          setUser(profile);
          setIsDemoMode(false);
        }
      }
    });

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  // Записываем устройство и проверяем, не закрыт ли доступ.
  // Здесь же срабатывает защита от «сменю почту и вернусь»: если устройство
  // или адрес в блокировке, новый аккаунт блокируется сразу.
  useEffect(() => {
    if (!isSupabaseConfigured || !user || isDemoMode) {
      setBan(null);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const deviceId = await getDeviceId();
        const status = await registerDevice(deviceId, getFingerprint(), getUserAgent());
        if (alive) setBan(status?.blocked ? status : null);
      } catch {
        // таблиц блокировок может ещё не быть — доступ не ограничиваем
        if (alive) setBan(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [user?.id, isDemoMode]);

  // Уведомления: привязываем это устройство к вошедшему аккаунту (иначе они уйдут прежнему владельцу).
  useEffect(() => {
    if (!isSupabaseConfigured || !user || isDemoMode) return;
    restorePush().catch(() => {});
  }, [user?.id, isDemoMode]);

  const recheckBan = useCallback(async () => {
    if (!isSupabaseConfigured || !user || isDemoMode) return;
    try {
      const status = await fetchMyBanStatus();
      setBan(status?.blocked ? status : null);
    } catch {}
  }, [user?.id, isDemoMode]);

  // «был(а) недавно»: отмечаем активность при открытии приложения и раз в 2 минуты
  useEffect(() => {
    if (!isSupabaseConfigured || !user) return;
    const ping = () => {
      if (userIdRef.current) touchLastSeen(userIdRef.current).then(() => {});
    };
    ping();
    const timer = setInterval(ping, 120000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && ping());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [user?.id]);

  const signIn = async (email: string, password: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      setUser({ ...DEMO_USER, display_name: email.split("@")[0] || DEMO_USER.display_name });
      setIsDemoMode(true);
      return {};
    }
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) return { error: humanError(error.message) };
      return {};
    } catch (err: any) {
      return { error: humanError(err?.message) };
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async (email: string, password: string, username: string, displayName: string): Promise<AuthResult> => {
    const wanted = username.replace(/^@/, "").trim();
    if (!isSupabaseConfigured) {
      setUser({
        id: `user-${Date.now()}`,
        username: wanted || "user_nova",
        display_name: displayName || "Новый пользователь",
        bio: "Пользователь AVYRON",
        is_online: true,
      });
      setIsDemoMode(true);
      return {};
    }
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { username: wanted.toLowerCase(), display_name: displayName.trim() } },
      });
      if (error) return { error: humanError(error.message) };
      if (!data.session) {
        return { notice: "Аккаунт создан. Подтвердите почту по ссылке из письма — или выключите «Confirm email» в Supabase." };
      }
      const profile = data.user ? await loadProfile(data.user.id) : null;
      if (profile && wanted && profile.username.toLowerCase() !== wanted.toLowerCase()) {
        return { notice: `Username @${wanted} занят, ваш — @${profile.username}` };
      }
      return {};
    } catch (err: any) {
      return { error: humanError(err?.message) };
    } finally {
      setIsLoading(false);
    }
  };

  const sendPhoneCode = async (phone: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) return {};
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({ phone, options: { channel: "sms", shouldCreateUser: true } });
      if (error) return { error: humanError(error.message) };
      return {};
    } catch (err: any) {
      return { error: humanError(err?.message) };
    } finally {
      setIsLoading(false);
    }
  };

  const verifyPhoneCode = async (phone: string, code: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      setUser({ ...DEMO_USER, phone });
      setIsDemoMode(true);
      return {};
    }
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.verifyOtp({ phone, token: code.trim(), type: "sms" });
      if (error) return { error: humanError(error.message) };
      return {};
    } catch (err: any) {
      return { error: humanError(err?.message) };
    } finally {
      setIsLoading(false);
    }
  };

  const completeSetup = async (displayName: string, username: string): Promise<AuthResult> => {
    if (!user) return {};
    const name = displayName.trim();
    const uname = username.replace(/^@/, "").trim().toLowerCase();
    if (isSupabaseConfigured && !isDemoMode) {
      const { error } = await supabase
        .from("profiles")
        .update({ display_name: name, username: uname, setup_done: true })
        .eq("id", user.id);
      if (error) return { error: humanError(error.message) };
    }
    setUser({ ...user, display_name: name, username: uname, setup_done: true });
    return {};
  };

  const signInAsDemo = () => {
    setUser(DEMO_USER);
    setIsDemoMode(true);
  };

  /** убирает из памяти приложения всё, что связано с вошедшим человеком */
  const resetLocalState = () => {
    setSessionNotice(null);
    setUser(null);
    setBan(null);
    setAccountPhone(null);
    if (!isSupabaseConfigured) setIsDemoMode(true);
  };

  const signOut = async () => {
    manualSignOut.current = true;
    if (isSupabaseConfigured && !isDemoMode) {
      // пока ещё вошли: иначе сервер не даст убрать подписку, и сообщения прежнего аккаунта продолжат приходить на это устройство
      await detachPush();
      await supabase.auth.signOut();
    }
    resetLocalState();
  };

  const deleteAccount = async (): Promise<AuthResult> => {
    if (!user) return {};
    if (!isSupabaseConfigured || isDemoMode) {
      await signOut();
      return {};
    }
    // пока идёт удаление, сервер может сам закрыть сессию — «сессия истекла» тогда показывать не нужно
    manualSignOut.current = true;
    try {
      await deleteMyAccount(user.id, detachPush);
    } catch (err: any) {
      manualSignOut.current = false;
      return { error: humanError(err?.message) };
    }
    // аккаунта на сервере уже нет: его сессия недействительна, поэтому выходим без обращения к серверу
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      /* сессия и так недействительна */
    }
    resetLocalState();
    return {};
  };

  const refreshProfile = async () => {
    if (!isSupabaseConfigured || !user || isDemoMode) return;
    const fresh = await loadProfile(user.id);
    if (fresh) setUser(fresh);
  };

  const updateProfile = async (updates: Partial<Profile>) => {
    if (!user) return;
    const before = user;
    setUser({ ...user, ...updates });
    if (!isSupabaseConfigured || isDemoMode) return;
    const { error } = await supabase
      .from("profiles")
      .update({
        display_name: updates.display_name,
        bio: updates.bio,
        phone: updates.phone,
        username: updates.username?.replace(/^@/, "").toLowerCase(),
        avatar_url: updates.avatar_url,
        avatar_video_url: updates.avatar_video_url,
        show_last_seen: updates.show_last_seen,
        allow_calls: updates.allow_calls,
        show_avatar: updates.show_avatar,
        restrict_incoming: updates.restrict_incoming,
        emoji_status: updates.emoji_status,
        emoji_status_until: updates.emoji_status_until,
        push_messages: updates.push_messages,
        push_calls: updates.push_calls,
        push_preview: updates.push_preview,
      })
      .eq("id", user.id);
    if (error) {
      setUser(before); // сервер не принял — возвращаем прежние значения
      throw new Error(humanError(error.message));
    }
  };

  const updateAvatar = async (uri: string, base64?: string | null, mimeType?: string | null, file?: Blob | null) => {
    if (!user) return;
    if (!isSupabaseConfigured || isDemoMode) {
      setUser({ ...user, avatar_url: uri });
      return;
    }
    const oldUrl = user.avatar_url;
    const publicUrl = await uploadFile({
      bucket: "avatars",
      userId: user.id,
      uri,
      base64,
      file,
      mimeType: mimeType || "image/jpeg",
      name: file ? "avatar.jpg" : undefined,
    });
    await updateProfile({ avatar_url: publicUrl });
    removeAvatarFile(oldUrl, user.id);
  };

  const removeAvatar = async () => {
    if (!user) return;
    const oldUrl = user.avatar_url;
    if (!isSupabaseConfigured || isDemoMode) {
      setUser({ ...user, avatar_url: null });
      return;
    }
    await updateProfile({ avatar_url: null });
    removeAvatarFile(oldUrl, user.id);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        ban,
        recheckBan,
        isLoading,
        isBooting,
        isDemoMode,
        signIn,
        signUp,
        accountPhone,
        sendPhoneCode,
        verifyPhoneCode,
        completeSetup,
        signInAsDemo,
        signOut,
        deleteAccount,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        updateProfile,
        updateAvatar,
        removeAvatar,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
