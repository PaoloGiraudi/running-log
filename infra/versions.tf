terraform {
  required_version = ">= 1.6"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.29"
    }
  }
}

# The provider reads CLOUDFLARE_API_TOKEN from the environment. Do not put the
# token in a .tf file:
#   export CLOUDFLARE_API_TOKEN=...
#
# The token needs, on this account:
#   Access: Apps and Policies                          -> Edit
#   Access: Organizations, Identity Providers, and Groups -> Edit
provider "cloudflare" {}
