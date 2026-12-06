import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { RealtimeChannel } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { callsSupported, callsUnavailableReason, createPeer, createStream, getLocalMedia, stopStream, switchCamera, turnConfigured } from "../lib/webrtc";
import { CallLog, Profile } from "../types";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";
import { hapticHeavy } from "../lib/haptics";
import { DEMO_CALLS } from "../lib/mockData";
import {
  appInFocus,
  closeNotices,
  showNotice,
  startDialTone,
  startRinging,
  stopDialTone,
  stopRinging,
} from "../lib/notify";
import { pushIncomingCall } from "../lib/push";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type CallPhase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";
export type CallKind = "audio" | "video";

export interface CallState {
  id: string;
  peer: Profile;
  kind: CallKind;
  isCaller: boolean;
  phase: CallPhase;
  startedAt?: number;
  endReason?: string;
}

interface CallContextType {
  call: CallState | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  seconds: number;
  supported: boolean;
  history: CallLog[];
  startCall: (peer: Profile, kind: CallKind) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => void;
  endCall: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  /** есть ли у устройства вторая камера, на которую можно переключиться во время звонка (на телефоне) */
  canSwitchCamera: boolean;
  switchCam: () => void;
  refreshHistory: () => Promise<void>;
  /** сколько пропущенных звонков человек ещё не просматривал */
  missedUnseen: number;
  /** отметить все пропущенные просмотренными */
  markMissedSeen: () => void;
}

const CallContext = createContext<CallContextType>({} as CallContextType);

const RING_TIMEOUT = 35000;

/** Подписывается на канал и дожидается подтверждения. */
const openChannel = (name: string, setup: (ch: RealtimeChannel) => void): Promise<RealtimeChannel> =>
  new Promise((resolve, reject) => {
    const ch = supabase.channel(name, { config: { broadcast: { self: false } } });
    setup(ch);
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") resolve(ch);
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(new Error("Нет связи с сервером"));
    });
  });

export const CallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const live = isSupabaseConfigured && !!user;

  const [call, setCall] = useState<CallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [history, setHistory] = useState<CallLog[]>([]);

  // «Просмотрено»: помним на устройстве время последнего пропущенного, который человек уже видел.
  const seenKey = `nova.calls.missedSeenAt.${user?.id ?? "guest"}`;
  const [missedSeenAt, setMissedSeenAt] = useState(0);
  const [seenLoaded, setSeenLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    setSeenLoaded(false);
    AsyncStorage.getItem(seenKey)
      .then((v) => {
        if (alive) setMissedSeenAt(Number(v) || 0);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setSeenLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [seenKey]);

  const missedUnseen = seenLoaded
    ? history.filter((x) => x.direction === "missed" && (Date.parse(x.at) || 0) > missedSeenAt).length
    : 0;

  const markMissedSeen = useCallback(() => {
    const latest = history.reduce((m, x) => (x.direction === "missed" ? Math.max(m, Date.parse(x.at) || 0) : m), 0);
    if (latest <= missedSeenAt) return;
    setMissedSeenAt(latest);
    AsyncStorage.setItem(seenKey, String(latest)).catch(() => {});
  }, [history, missedSeenAt, seenKey]);

  const peerRef = useRef<RTCPeerConnection | null>(null);
  const roomRef = useRef<RealtimeChannel | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const callRef = useRef<CallState | null>(null);
  const dbIdRef = useRef<string | null>(null);
  const pendingIce = useRef<any[]>([]);
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedRef = useRef<number | null>(null);
  /** канал, по которому зовём собеседника; приглашение повторяем, пока идёт дозвон */
  const inviteRef = useRef<RealtimeChannel | null>(null);
  const inviteTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** перезапуск соединения пробуем один раз за звонок */
  const restartedRef = useRef(false);

  callRef.current = call;

  // ───────────────────────────── история ────────────────────────────────────

  const refreshHistory = useCallback(async () => {
    if (!live) {
      setHistory(DEMO_CALLS);
      return;
    }
    try {
      const { data, error } = await supabase.rpc("get_my_calls");
      if (error) throw error;
      const list: CallLog[] = ((data as any[]) || []).map((r) => ({
        id: r.id,
        user: r.other_user,
        kind: r.kind,
        direction: r.status === "missed" && r.direction === "incoming" ? "missed" : r.direction,
        at: r.created_at,
        duration: r.duration || undefined,
      }));
      setHistory(list);
    } catch {
      /* таблицы звонков может ещё не быть — не шумим */
    }
  }, [live]);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  // ───────────────────────────── уборка ─────────────────────────────────────

  const cleanup = useCallback((keepPhase?: CallState | null) => {
    if (ringTimer.current) {
      clearTimeout(ringTimer.current);
      ringTimer.current = null;
    }
    if (inviteTimer.current) {
      clearInterval(inviteTimer.current);
      inviteTimer.current = null;
    }
    stopRinging();
    stopDialTone();
    closeNotices("nova-call");

    try {
      peerRef.current?.close();
    } catch {}
    peerRef.current = null;
    restartedRef.current = false;

    if (inviteRef.current) {
      supabase.removeChannel(inviteRef.current);
      inviteRef.current = null;
    }
    if (roomRef.current) {
      supabase.removeChannel(roomRef.current);
      roomRef.current = null;
    }
    stopStream(localRef.current);
    localRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    pendingIce.current = [];
    startedRef.current = null;
    setSeconds(0);
    setMicOn(true);
    setCamOn(true);
    setCall(keepPhase ?? null);
  }, []);

  const finish = useCallback(
    (status: "answered" | "declined" | "cancelled" | "missed" | "failed", reason?: string) => {
      const current = callRef.current;
      const duration = startedRef.current ? Math.round((Date.now() - startedRef.current) / 1000) : 0;

      if (live && dbIdRef.current) {
        supabase.rpc("close_call", { _id: dbIdRef.current, _status: status, _duration: duration }).then(() => refreshHistory());
      }
      dbIdRef.current = null;

      if (current) {
        cleanup({ ...current, phase: "ended", endReason: reason });
        setTimeout(() => setCall((c) => (c?.phase === "ended" ? null : c)), 1800);
      } else {
        cleanup(null);
      }
    },
    [cleanup, live, refreshHistory]
  );

  // ───────────────────── соединение между устройствами ──────────────────────

  const send = (event: string, payload: Record<string, unknown>) => {
    roomRef.current?.send({ type: "broadcast", event, payload });
  };

  const attachPeerHandlers = (pc: RTCPeerConnection) => {
    const remote = createStream();
    setRemoteStream(remote);

    pc.ontrack = (e) => {
      e.streams[0]?.getTracks().forEach((t) => {
        if (!remote.getTracks().includes(t)) remote.addTrack(t);
      });
      setRemoteStream(createStream(remote.getTracks()));
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) send("ice", { candidate: e.candidate.toJSON() });
    };

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;

      if (s === "connected") {
        stopRinging();
        stopDialTone();
        closeNotices("nova-call");
        if (!startedRef.current) startedRef.current = Date.now();
        setCall((c) => (c ? { ...c, phase: "active", startedAt: startedRef.current! } : c));
        return;
      }

      if (s === "failed") {
        // Прежде чем сдаваться, пробуем пересобрать соединение: часто помогает,
        // когда человек перешёл с Wi-Fi на мобильный интернет.
        if (!restartedRef.current && callRef.current?.isCaller) {
          restartedRef.current = true;
          showToast("Связь прервалась, восстанавливаю…", "refresh");
          (async () => {
            try {
              pc.restartIce?.();
              const offer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(offer);
              send("offer", { sdp: pc.localDescription });
            } catch {}
          })();
          setTimeout(() => {
            if (peerRef.current === pc && pc.connectionState !== "connected") {
              showToast(
                turnConfigured
                  ? "Не удалось восстановить связь. Проверьте интернет."
                  : "Соединение не установилось. Нужен TURN-сервер — без него часть звонков не проходит.",
                "alert-circle"
              );
              finish("failed", "Не удалось соединиться");
            }
          }, 9000);
          return;
        }

        showToast(
          turnConfigured ? "Не удалось соединиться" : "Соединение не установилось. Нужен TURN-сервер.",
          "alert-circle"
        );
        finish("failed", "Не удалось соединиться");
        return;
      }

      if (s === "disconnected") {
        // Короткий провал связи — обычное дело, даём время восстановиться.
        setTimeout(() => {
          if (peerRef.current !== pc) return;
          if (pc.connectionState === "disconnected") {
            try {
              pc.restartIce?.();
            } catch {}
            setTimeout(() => {
              if (peerRef.current === pc && pc.connectionState === "disconnected") {
                finish("answered", "Связь прервалась");
              }
            }, 6000);
          }
        }, 4000);
      }
    };
  };

  const applyPendingIce = async (pc: RTCPeerConnection) => {
    for (const c of pendingIce.current) {
      try {
        await pc.addIceCandidate(c);
      } catch {}
    }
    pendingIce.current = [];
  };

  /** Общий канал звонка: по нему идут offer, answer и кандидаты. */
  const joinRoom = async (callId: string, isCaller: boolean) => {
    const room = await openChannel(`nova-call-${callId}`, (ch) => {
      ch.on("broadcast", { event: "ready" }, async () => {
        // собеседник принял — больше не зовём и отправляем предложение
        if (inviteTimer.current) {
          clearInterval(inviteTimer.current);
          inviteTimer.current = null;
        }
        stopDialTone();
        if (!isCaller || !peerRef.current) return;
        const pc = peerRef.current;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        send("offer", { sdp: pc.localDescription });
      });

      ch.on("broadcast", { event: "offer" }, async ({ payload }) => {
        const pc = peerRef.current;
        if (!pc) return;
        await pc.setRemoteDescription(payload.sdp);
        await applyPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send("answer", { sdp: pc.localDescription });
      });

      ch.on("broadcast", { event: "answer" }, async ({ payload }) => {
        const pc = peerRef.current;
        // ждём ответ только на своё предложение — в том числе на повторное,
        // которое отправляем при восстановлении связи
        if (!pc || pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(payload.sdp);
        await applyPendingIce(pc);
      });

      ch.on("broadcast", { event: "ice" }, async ({ payload }) => {
        const pc = peerRef.current;
        if (!pc) return;
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(payload.candidate);
          } catch {}
        } else {
          pendingIce.current.push(payload.candidate);
        }
      });

      ch.on("broadcast", { event: "decline" }, () => {
        showToast("Собеседник отклонил звонок", "call");
        finish("declined", "Звонок отклонён");
      });

      ch.on("broadcast", { event: "hangup" }, () => {
        finish(startedRef.current ? "answered" : "cancelled", "Звонок завершён");
      });

      ch.on("broadcast", { event: "busy" }, () => {
        showToast("Собеседник сейчас на другом звонке", "call");
        finish("declined", "Занято");
      });
    });
    roomRef.current = room;
    return room;
  };

  // ─────────────────── приём входящих приглашений ───────────────────────────

  useEffect(() => {
    if (!live || !user) return;
    const ch = supabase.channel(`nova-user-${user.id}`, { config: { broadcast: { self: false } } });

    ch.on("broadcast", { event: "invite" }, async ({ payload }) => {
      const { callId, from, kind } = payload as { callId: string; from: Profile; kind: CallKind };

      // приглашение повторяется, пока идёт дозвон — повтор пропускаем
      if (callRef.current?.id === callId) return;

      // уже разговариваем — сообщаем, что занято
      if (callRef.current) {
        const tmp = supabase.channel(`nova-call-${callId}`, { config: { broadcast: { self: false } } });
        tmp.subscribe((s) => {
          if (s === "SUBSCRIBED") {
            tmp.send({ type: "broadcast", event: "busy", payload: {} });
            setTimeout(() => supabase.removeChannel(tmp), 400);
          }
        });
        return;
      }

      if (user.allow_calls === false) return;

      hapticHeavy();
      setCall({ id: callId, peer: from, kind, isCaller: false, phase: "incoming" });
      startRinging();

      // если человек в другой вкладке — показываем уведомление поверх всего
      if (!appInFocus()) {
        showNotice({
          title: "Входящий звонок",
          body: `${from.display_name} ${kind === "video" ? "видеозвонок" : "звонит вам"}`,
          tag: "nova-call",
          sticky: true,
        });
      }

      ringTimer.current = setTimeout(() => {
        if (callRef.current?.phase === "incoming") {
          finish("missed", "Пропущенный звонок");
        }
      }, RING_TIMEOUT);
    });

    ch.subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, user?.id, user?.allow_calls]);

  // таймер разговора
  useEffect(() => {
    if (call?.phase !== "active") return;
    const t = setInterval(() => {
      if (startedRef.current) setSeconds(Math.round((Date.now() - startedRef.current) / 1000));
    }, 500);
    return () => clearInterval(t);
  }, [call?.phase]);

  // ─────────────────────────── действия ─────────────────────────────────────

  const startCall = async (peer: Profile, kind: CallKind) => {
    if (!callsSupported) {
      showToast(callsUnavailableReason(), "information-circle");
      return;
    }
    if (!live || !user) {
      showToast("Звонки работают только с подключённой базой", "information-circle");
      return;
    }
    if (callRef.current) return;
    if (peer.allow_calls === false) {
      showToast(`${peer.display_name.split(" ")[0]} отключил приём звонков`, "call");
      return;
    }

    const { stream, error } = await getLocalMedia(kind === "video");
    if (!stream) {
      showToast(error || "Нет доступа к микрофону", "alert-circle");
      return;
    }

    const callId = `${user.id.slice(0, 8)}-${Date.now().toString(36)}`;
    localRef.current = stream;
    setLocalStream(stream);
    setCall({ id: callId, peer, kind, isCaller: true, phase: "outgoing" });

    try {
      await joinRoom(callId, true);

      const pc = createPeer();
      peerRef.current = pc;
      attachPeerHandlers(pc);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      // зовём собеседника через его личный канал
      const invite = supabase.channel(`nova-user-${peer.id}`, { config: { broadcast: { self: false } } });
      inviteRef.current = invite;
      await new Promise<void>((resolve) => {
        invite.subscribe((s) => {
          if (s === "SUBSCRIBED") resolve();
          else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") resolve();
        });
      });

      const invitePayload = {
        callId,
        kind,
        from: {
          id: user.id,
          username: user.username,
          display_name: user.display_name,
          avatar_url: user.avatar_url,
          is_verified: user.is_verified,
          premium_tier: user.premium_tier,
          premium_until: user.premium_until,
        },
      };
      const ring = () => {
        invite.send({ type: "broadcast", event: "invite", payload: invitePayload }).catch(() => {});
      };
      // Запись о звонке нужна и серверу: по ней функция уведомлений убеждается, что звонок настоящий,
      // а сама база не даёт звонить тем, кто отключил приём звонков.
      const logged = await supabase.rpc("log_call", { _callee: peer.id, _kind: kind });
      if (logged.error && /^Звонок невозможен/.test(logged.error.message || "")) throw new Error(logged.error.message.replace(/^Звонок невозможен:\s*/, ""));
      dbIdRef.current = (logged.data as string) || null;

      // Уведомление на устройство собеседника — на случай, если приложение закрыто.
      pushIncomingCall(peer.id, kind);

      ring();

      // Повторяем приглашение: собеседник мог открыть приложение секундой позже
      // или по уведомлению — тогда он всё равно увидит звонок.
      inviteTimer.current = setInterval(ring, 2500);
      startDialTone();

      ringTimer.current = setTimeout(() => {
        if (callRef.current && callRef.current.phase === "outgoing") {
          send("hangup", {});
          showToast("Собеседник не ответил", "call");
          finish("missed", "Нет ответа");
        }
      }, RING_TIMEOUT);
    } catch (err: any) {
      showToast(err?.message || "Не удалось позвонить", "alert-circle");
      finish("failed", "Не удалось позвонить");
    }
  };

  const acceptCall = async () => {
    const current = callRef.current;
    if (!current || current.phase !== "incoming") return;
    if (ringTimer.current) clearTimeout(ringTimer.current);
    stopRinging();
    closeNotices("nova-call");

    const { stream, error } = await getLocalMedia(current.kind === "video");
    if (!stream) {
      showToast(error || "Нет доступа к микрофону", "alert-circle");
      send("decline", {});
      finish("declined", "Нет доступа к микрофону");
      return;
    }

    localRef.current = stream;
    setLocalStream(stream);
    setCall({ ...current, phase: "connecting" });

    try {
      await joinRoom(current.id, false);
      const pc = createPeer();
      peerRef.current = pc;
      attachPeerHandlers(pc);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      send("ready", {});
    } catch (err: any) {
      showToast(err?.message || "Не удалось соединиться", "alert-circle");
      finish("failed", "Не удалось соединиться");
    }
  };

  const declineCall = () => {
    const current = callRef.current;
    if (!current) return;
    (async () => {
      try {
        if (!roomRef.current) await joinRoom(current.id, false);
        send("decline", {});
      } catch {}
      finish("declined", "Вы отклонили звонок");
    })();
  };

  const endCall = () => {
    const current = callRef.current;
    if (!current) return;
    send("hangup", {});
    finish(startedRef.current ? "answered" : "cancelled", "Звонок завершён");
  };

  const toggleMic = () => {
    const track = localRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
  };

  const toggleCam = () => {
    const track = localRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
  };

  const switchCam = () => {
    if (localRef.current && switchCamera) switchCamera(localRef.current);
  };

  // Пока идёт звонок, экран не гасим: иначе на телефоне он заблокируется посреди разговора.
  const inCall = !!call && call.phase !== "ended";
  useEffect(() => {
    if (!inCall) return;
    activateKeepAwakeAsync("nova-call").catch(() => {});
    return () => {
      deactivateKeepAwake("nova-call").catch(() => {});
    };
  }, [inCall]);

  // уходим со страницы — завершаем звонок (в браузере; у приложения на телефоне такого события нет)
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    const onUnload = () => {
      if (callRef.current) send("hangup", {});
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  return (
    <CallContext.Provider
      value={{
        call,
        localStream,
        remoteStream,
        micOn,
        camOn,
        seconds,
        supported: callsSupported,
        history,
        startCall,
        acceptCall,
        declineCall,
        endCall,
        toggleMic,
        toggleCam,
        canSwitchCamera: !!switchCamera && call?.kind === "video",
        switchCam,
        refreshHistory,
        missedUnseen,
        markMissedSeen,
      }}
    >
      {children}
    </CallContext.Provider>
  );
};

export const useCall = () => useContext(CallContext);
