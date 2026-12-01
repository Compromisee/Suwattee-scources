/**
 * The configuration shape this repository returns.
 *
 * `cloudflareResolutionURL` is documented behaviour (suwatte.app/developers/
 * networking: "Set cloudflareResolutionURL in your configuration. The app opens
 * that page when a challenge appears.") and the runtime reads it, but the
 * `SourceConfiguration` type shipped in @suwatte/toolchain 1.0.0 does not declare
 * it yet. Rather than silence the checker with a cast, the extra field is
 * declared here once and every source returns this wider type.
 */
import type { SourceConfiguration } from "@suwatte/toolchain";

export type SuwatteConfiguration = SourceConfiguration & {
  /** Page the app opens to clear a Cloudflare challenge for this source. */
  cloudflareResolutionURL?: string;
};
