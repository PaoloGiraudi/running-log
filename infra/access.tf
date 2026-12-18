# Cloudflare Access for the runs dashboard, declared end to end.
#
# Prerequisite (one-time, cannot be declared here): Zero Trust must be enabled
# on the account. That step creates the organization and asks for payment
# details even on the free plan. Once it exists, everything below is code.

# The identity provider the login page uses. One-time PIN means "enter your
# email, receive a code", with no Cloudflare or Google account required.
resource "cloudflare_zero_trust_access_identity_provider" "one_time_pin" {
  account_id = var.account_id
  name       = "One-time PIN"
  type       = "onetimepin"
  config     = {}
}

# Reusable allow policy. The emails are OR'd together.
resource "cloudflare_zero_trust_access_policy" "owners" {
  account_id = var.account_id
  name       = "Allow owners"
  decision   = "allow"

  include = [
    for email in var.allowed_emails : {
      email = { email = email }
    }
  ]
}

resource "cloudflare_zero_trust_access_application" "dashboard" {
  account_id       = var.account_id
  name             = var.app_name
  domain           = var.domain
  type             = "self_hosted"
  session_duration = var.session_duration

  # Only the one-time PIN provider, and skip the provider picker: the visitor
  # sees the email form immediately.
  allowed_idps              = [cloudflare_zero_trust_access_identity_provider.one_time_pin.id]
  auto_redirect_to_identity = true

  policies = [
    {
      id         = cloudflare_zero_trust_access_policy.owners.id
      precedence = 1
    }
  ]
}

# --- install assets -------------------------------------------------------
#
# Only the web app manifest and its icons are public. Browser installability
# checks fetch them outside the page's authenticated context and treat the
# Access login redirect as "no manifest". Everything else, including the
# service worker and the app bundles, stays behind the allow policy because the
# authenticated page fetches those with the Access session. Cloudflare flags any
# bypass policy as critical; this is the minimum public surface for install.

resource "cloudflare_zero_trust_access_policy" "public_assets" {
  account_id = var.account_id
  name       = "Bypass install assets"
  decision   = "bypass"

  include = [
    {
      everyone = {}
    }
  ]
}

locals {
  public_paths = toset([
    "manifest.webmanifest",
    "icons/*",
  ])
}

resource "cloudflare_zero_trust_access_application" "public_assets" {
  for_each = local.public_paths

  account_id = var.account_id
  name       = "${var.app_name} install ${each.key}"
  domain     = "${var.domain}/${each.key}"
  type       = "self_hosted"

  policies = [
    {
      id         = cloudflare_zero_trust_access_policy.public_assets.id
      precedence = 1
    }
  ]
}

