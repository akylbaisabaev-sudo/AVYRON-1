import { Attachment } from "../types";

/** Единое правило «что считать фото, видео и документом» — для поиска по чату и для профиля. */
export const isImageAtt = (a: Attachment) => a.type === "image" || (a.type === "file" && !!a.mime?.startsWith("image/"));
export const isVideoAtt = (a: Attachment) => a.type === "video" || (a.type === "file" && !!a.mime?.startsWith("video/"));
/** Документ: файл, который не фото и не видео (карточки контакта и места сюда не входят). */
export const isDocAtt = (a: Attachment) => a.type === "file" && !isImageAtt(a) && !isVideoAtt(a);
