import * as api from "./api";

/**
 * «Голос в текст»: готовые расшифровки живут в памяти, пока открыта вкладка, а повторное нажатие
 * во время запроса не создаёт второй запрос. Сам текст хранит сервер, поэтому после перезагрузки он придёт мгновенно.
 */
const done = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

const keyOf = (messageId: string, attId: string) => `${messageId}:${attId}`;

export const cachedTranscript = (messageId: string, attId: string): string | null => done.get(keyOf(messageId, attId)) ?? null;

export const requestTranscript = (messageId: string, attId: string): Promise<string> => {
  const k = keyOf(messageId, attId);
  const hit = done.get(k);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(k);
  if (running) return running;
  const p = api
    .transcribeVoice(messageId, attId)
    .then((text) => {
      done.set(k, text);
      return text;
    })
    .finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
};
