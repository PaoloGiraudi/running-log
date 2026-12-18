variable "account_id" {
  description = "Cloudflare account id that owns the Zero Trust organization."
  type        = string
}

variable "domain" {
  description = "Hostname the dashboard is served on. Must match the custom_domain route in apps/runs-dashboard/wrangler.jsonc."
  type        = string
}

variable "allowed_emails" {
  description = "Email addresses allowed to sign in to the dashboard."
  type        = list(string)

  validation {
    condition     = length(var.allowed_emails) > 0
    error_message = "At least one email is required; an Access application with no allow policy locks everyone out."
  }
}

variable "team_name" {
  description = "Zero Trust team name, the subdomain of <team>.cloudflareaccess.com. Only used for the team_domain output."
  type        = string
  default     = ""

  validation {
    condition     = var.team_name == "" || !endswith(var.team_name, ".cloudflareaccess.com")
    error_message = "Use the team name only (e.g. \"your-team\"), not the full *.cloudflareaccess.com domain."
  }
}

variable "app_name" {
  description = "Display name of the Access application."
  type        = string
  default     = "runs-dashboard"
}

variable "session_duration" {
  description = "How long an Access session lasts before re-authentication."
  type        = string
  default     = "24h"
}
