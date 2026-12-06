/**
 * Приводит введённый номер к международному виду (+996700123456) или возвращает null.
 * Понимает: «+996 700 123 456», «0700 123 456», «700123456», «8 900 123-45-67», «00996…».
 */
export const normalizePhone = (input: string): string | null => {
  const s = (input || "").trim();
  if (!s) return null;
  let d = s.replace(/\D/g, "");
  if (!d) return null;
  if (!s.startsWith("+")) {
    if (d.startsWith("00")) d = d.slice(2);
    else if (d.length === 10 && d.startsWith("0")) d = "996" + d.slice(1); // 0700 123 456
    else if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1); //   8 900 123 45 67
    else if (d.length === 9) d = "996" + d; //                                  700 123 456
  }
  if (d.startsWith("9960") && d.length === 13) d = "996" + d.slice(4); // +996 0700… — лишний ноль
  return /^[1-9]\d{7,14}$/.test(d) ? "+" + d : null;
};

/** +996700123456 → «+996 700 123 456» (для красивого показа) */
export const formatPhone = (value: string): string => {
  const d = (value || "").replace(/\D/g, "");
  if (d.startsWith("996") && d.length === 12) return `+996 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
  if (d.startsWith("7") && d.length === 11) return `+7 ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  return d ? "+" + d : "";
};
