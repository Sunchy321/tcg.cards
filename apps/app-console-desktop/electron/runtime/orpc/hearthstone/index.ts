import { announcementRouter } from './announcement';
import { hsdataRouter } from '../hsdata';
import { setRouter } from './set';
import { tagRouter } from './tag';
import { unpackImportRouter } from './unpack-import';
import { createLegalityRouter } from '../legality';

export const hearthstoneRouter = {
  legality:     createLegalityRouter('hearthstone'),
  announcement: announcementRouter,
  set:          setRouter,
  tag:          tagRouter,
  ...hsdataRouter,
  unpack:       unpackImportRouter,
};
