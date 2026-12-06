import { ReportReason } from "../types";
import { IconName } from "../components/IconButton";

/** Причины жалобы в том порядке, в каком их видит человек. */
export const REPORT_REASONS: { key: ReportReason; label: string; hint: string; icon: IconName }[] = [
  { key: "spam", label: "Спам", hint: "Реклама, навязчивые рассылки", icon: "mail-unread-outline" },
  { key: "scam", label: "Мошенничество", hint: "Обман, фишинг, выманивание денег или кодов", icon: "warning-outline" },
  { key: "abuse", label: "Оскорбления и травля", hint: "Унижения, преследование, разжигание ненависти", icon: "sad-outline" },
  { key: "violence", label: "Насилие и угрозы", hint: "Угрозы, призывы к насилию, опасные действия", icon: "flame-outline" },
  { key: "sexual", label: "Сексуальный контент", hint: "Откровенные материалы без согласия или для взрослых", icon: "eye-off-outline" },
  { key: "child_safety", label: "Опасность для детей", hint: "Любой контент, вредящий несовершеннолетним", icon: "shield-outline" },
  { key: "other", label: "Другое", hint: "Опишите, что не так", icon: "ellipsis-horizontal-circle-outline" },
];

export const reasonLabel = (r: ReportReason): string => REPORT_REASONS.find((x) => x.key === r)?.label || "Другое";
