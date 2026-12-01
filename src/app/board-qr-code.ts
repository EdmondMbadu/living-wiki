import { channelLink, type SharingChannel } from '../../functions/src/sharing-channel-model';
import { generateQrSvgDataUrl } from './qr-code';

/** A printed board link must survive edits and work when scanned off-device. */
export function publicBoardQrUrl(boardId: string, channel?:SharingChannel): string {
  const url=`https://www.livingwiki.com/boards/${encodeURIComponent(boardId)}`;
  return channel ? channelLink(url,channel) : url;
}

export function publicBoardQrImageUrl(boardId: string, channel?:SharingChannel): string {
  return generateQrSvgDataUrl(publicBoardQrUrl(boardId,channel));
}
