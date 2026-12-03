variable "localized_static_rewrite_hosts" {
  description = "Select sites from the localized page manifest by exact hostname or a leading *. wildcard after their localized assets are deployed."
  type        = set(string)
  default     = ["tcg.cards", "*.tcg.cards"]
}

locals {
  localized_sites = jsondecode(file("${path.module}/../../packages/ui/worker/localized-sites.json"))
  localized_page_hosts = {
    for site in values(local.localized_sites) : site.hostname => site.paths
    if anytrue([
      for host_pattern in var.localized_static_rewrite_hosts :
      site.hostname == host_pattern || (
        startswith(host_pattern, "*.") && endswith(site.hostname, trimprefix(host_pattern, "*"))
      )
    ])
  }
  localized_page_matches = [
    for hostname, paths in local.localized_page_hosts :
    "(http.host eq ${jsonencode(hostname)} and raw.http.request.uri.path in {${join(" ", [for path in paths : jsonencode(path)])}})"
  ]
  localized_page_scope = length(local.localized_page_matches) > 0 ? "(${join(" or ", local.localized_page_matches)})" : "false"
  localized_page_request = join(" and ", [
    local.localized_page_scope,
    "http.request.method eq \"GET\"",
  ])

  # Keep requests with other cookies on the Worker so account settings still take precedence.
  localized_page_public_request = join(" and ", [
    local.localized_page_request,
    "raw.http.request.uri.query eq \"\"",
    "not any(http.request.headers.names[*] in {\"authorization\" \"range\"})",
  ])
  localized_browser_language = "http.request.accepted_languages[0]"
  localized_languages = {
    en  = "${local.localized_browser_language} wildcard \"en\" or ${local.localized_browser_language} wildcard \"en-*\" or not any(http.request.headers.names[*] eq \"accept-language\")"
    zhs = "${local.localized_browser_language} wildcard \"zh\" or ${local.localized_browser_language} wildcard \"zh-*\""
  }
  localized_asset_prefix = {
    for locale in keys(local.localized_languages) : locale => "/__localized/${locale}"
  }
  localized_asset_response = join(" and ", [
    local.localized_page_request,
    "starts_with(http.request.uri.path, \"/__localized/\")",
    "http.response.code eq 200",
    "http.response.content_type.media_type eq \"text/html\"",
  ])
  localized_rewrites_enabled = length(local.localized_page_hosts) > 0

  # Preserve the existing zone-wide security headers before adding page-specific headers.
  existing_security_headers_rule = {
    ref         = "7dea73f639fc40289b089dfd98507f8d"
    description = "向响应添加静态标头 [模板]"
    expression  = "true"
    action      = "rewrite"
    enabled     = true
    action_parameters = {
      headers = {
        "Content-Security-Policy" = {
          operation = "add"
          value     = "base-uri 'self'; default-src 'none'; style-src 'unsafe-inline' 'self' *.tcg.cards tcg.cards; script-src 'unsafe-inline' 'self' 'wasm-unsafe-eval' *.tcg.cards tcg.cards static.cloudflareinsights.com; img-src 'self' data: blob: *.tcg.cards tcg.cards; media-src 'self' *.tcg.cards tcg.cards; font-src 'self' *.tcg.cards tcg.cards; connect-src 'self' *.tcg.cards tcg.cards; worker-src 'self'; frame-src 'none'; form-action 'self' *.tcg.cards tcg.cards;"
        }
        "Referrer-Policy" = {
          operation = "add"
          value     = "strict-origin-when-cross-origin"
        }
        "X-Frame-Options" = {
          operation = "add"
          value     = "DENY"
        }
      }
    }
  }
}

moved {
  from = cloudflare_ruleset.magic_data_sources_rewrite
  to   = cloudflare_ruleset.localized_pages_rewrite
}

moved {
  from = cloudflare_ruleset.magic_data_sources_response_headers
  to   = cloudflare_ruleset.localized_pages_response_headers
}

resource "cloudflare_ruleset" "localized_pages_rewrite" {
  zone_id = var.cloudflare_zone_id
  name    = "URL rewrites for tcg.cards"
  kind    = "zone"
  phase   = "http_request_transform"

  rules = [
    for locale, browser_match in local.localized_languages : {
      ref         = "localized_pages_${locale}"
      description = "Serve the ${locale} prerendered page"
      expression  = "(${local.localized_page_public_request} and (http.cookie eq \"i18n_redirected=${locale}\" or (http.cookie eq \"\" and (${browser_match}))))"
      action      = "rewrite"
      enabled     = local.localized_rewrites_enabled
      action_parameters = {
        uri = {
          path = {
            expression = "concat(${jsonencode(local.localized_asset_prefix[locale])}, http.request.uri.path)"
          }
        }
      }
    }
  ]
}

resource "cloudflare_ruleset" "localized_pages_response_headers" {
  zone_id = var.cloudflare_zone_id
  name    = "default"
  kind    = "zone"
  phase   = "http_response_headers_transform"

  rules = concat(
    [local.existing_security_headers_rule],
    [{
      ref         = "localized_pages_browser_cache"
      description = "Recheck the interface language on every navigation"
      expression  = "(${local.localized_asset_response})"
      action      = "rewrite"
      enabled     = local.localized_rewrites_enabled
      action_parameters = {
        headers = {
          "cache-control" = {
            operation = "set"
            value     = "private, no-store"
          }
        }
      }
    }],
    [
      for locale, prefix in local.localized_asset_prefix : {
        ref         = "localized_pages_cookie_${locale}"
        description = "Remember the ${locale} interface language on the first visit"
        expression  = "(${local.localized_asset_response} and starts_with(http.request.uri.path, ${jsonencode("${prefix}/")}) and http.cookie eq \"\")"
        action      = "rewrite"
        enabled     = local.localized_rewrites_enabled
        action_parameters = {
          headers = {
            "set-cookie" = {
              operation = "add"
              value     = "i18n_redirected=${locale}; Path=/; Max-Age=31536000; SameSite=Lax; Secure"
            }
          }
        }
      }
    ],
  )
}
