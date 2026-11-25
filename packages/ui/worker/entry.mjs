import nitro from '#localized-original-entry';
import paths from '#localized-page-paths';
import { serveLocalizedPage } from './localized-pages';

export default {
  ...nitro,
  /** Handles eligible HTML requests before invoking the generated Nitro Worker. */
  fetch(request, env, ctx) {
    return serveLocalizedPage(
      request,
      paths,
      url => env.ASSETS.fetch(url),
      input => nitro.fetch(input, env, ctx),
    );
  },
};
