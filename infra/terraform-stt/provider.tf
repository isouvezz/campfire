terraform {
  required_version = ">= 1.10"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 5.0"
    }
  }

  # 원격 state — 운영 인프라(infra/terraform/)와 동일 버킷, key만 분리.
  # 운영 인프라(web/livekit/egress/managed PG) state와 잠금·읽기 모두 격리되므로
  # STT 작업이 운영 인프라에 영향 0. blast radius 최소화.
  # 자격증명은 환경변수 AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY로 주입.
  backend "s3" {
    bucket                      = "campfire-tfstate"
    key                         = "campfire/stt/terraform.tfstate" # 운영 (campfire/terraform.tfstate)과 분리
    region                      = "ap-seoul-1"
    endpoints                   = { s3 = "https://cnjym6jpawby.compat.objectstorage.ap-seoul-1.oraclecloud.com" }
    use_lockfile                = false # OCI S3 호환이 lock PutObject AWS chunked encoding 미지원(501)
    skip_region_validation      = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true
  }
}

provider "oci" {
  tenancy_ocid     = var.tenancy_ocid
  user_ocid        = var.user_ocid
  fingerprint      = var.api_key_fingerprint
  private_key_path = var.api_private_key_path
  region           = var.region
}
