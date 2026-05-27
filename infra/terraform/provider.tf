terraform {
  required_version = ">= 1.10" # use_lockfile(S3 네이티브 잠금)

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 5.0"
    }
  }

  # 원격 state — OCI Object Storage(S3 호환). 잠금=use_lockfile.
  # 자격증명은 여기 박지 말 것(이 파일은 커밋됨) → env AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY로 주입.
  # state 버킷은 state-backend.tf(campfire-tfstate, versioning ON).
  backend "s3" {
    bucket       = "campfire-tfstate"
    key          = "campfire/terraform.tfstate"
    region       = "ap-seoul-1"
    endpoints    = { s3 = "https://cnjym6jpawby.compat.objectstorage.ap-seoul-1.oraclecloud.com" }
    use_lockfile = false # OCI S3 호환이 lock PutObject의 AWS chunked encoding 미지원(501) → 잠금 비활성
    # OCI S3 호환용 — AWS 전용 검증/체크섬 비활성 + path-style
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
