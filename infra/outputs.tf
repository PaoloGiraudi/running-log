output "login_url" {
  description = "URL of the protected dashboard."
  value       = "https://${var.domain}"
}

output "access_aud" {
  description = "Audience tag the Worker verifies in Cf-Access-Jwt-Assertion."
  value       = cloudflare_zero_trust_access_application.dashboard.aud
}

output "team_domain" {
  description = "Access team domain the Worker uses as the JWT issuer and JWKS host. Set team_name to populate it."
  value       = var.team_name == "" ? null : "${var.team_name}.cloudflareaccess.com"
}

output "wrangler_vars" {
  description = "The two values apps/runs-dashboard/wrangler.jsonc needs under vars."
  value = {
    ACCESS_TEAM_DOMAIN = var.team_name == "" ? "" : "${var.team_name}.cloudflareaccess.com"
    ACCESS_AUD         = cloudflare_zero_trust_access_application.dashboard.aud
  }
}
