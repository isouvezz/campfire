# ============================================
# OCI 인증 — 운영 terraform과 동일 값 사용 (사용자 tfvars에 복사)
# ============================================
variable "tenancy_ocid" {
  description = "OCI Tenancy OCID"
  type        = string
}

variable "user_ocid" {
  description = "OCI User OCID"
  type        = string
}

variable "api_key_fingerprint" {
  description = "OCI API Key Fingerprint"
  type        = string
}

variable "api_private_key_path" {
  description = "OCI API Signing Key PEM 파일 경로 (예: ~/.oci/campfire_api_key.pem)"
  type        = string
}

variable "region" {
  description = "OCI 리전 (예: ap-seoul-1)"
  type        = string
}

variable "compartment_ocid" {
  description = "리소스 생성할 Compartment OCID (운영과 동일)"
  type        = string
}

variable "ssh_public_key_path" {
  description = "VM 접속용 SSH 공개키 경로"
  type        = string
  default     = "~/.ssh/id_rsa.pub"
}

# ============================================
# 기존 인프라 참조 — 운영에서 만든 VCN/subnet/security list를 data source로 재사용
# ============================================
variable "vcn_display_name" {
  description = "운영에서 만든 VCN의 display_name (data source lookup용)"
  type        = string
  default     = "campfire-vcn"
}

variable "subnet_display_name" {
  description = "운영에서 만든 public subnet의 display_name"
  type        = string
  default     = "campfire-public-subnet"
}

# ============================================
# STT 호스트 (docs/stt-pipeline.md Phase 1)
# ============================================
variable "stt_host_count" {
  description = "STT(Daglo) 호스트 수. Phase 1: 1. Phase 2 증설 시 N으로 상향."
  type        = number
  default     = 1
}

variable "stt_instance_shape" {
  description = "STT 호스트 shape. A1.Flex 권장 (Always Free 한도)."
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "stt_instance_ocpus" {
  description = "STT 호스트 OCPU. Daglo 컨테이너 1개당 ~1 OCPU + 헤드룸."
  type        = number
  default     = 4
}

variable "stt_instance_memory_gb" {
  description = "STT 호스트 메모리 (GB). Daglo + nginx + sidecar."
  type        = number
  default     = 8
}

variable "stt_boot_volume_gb" {
  description = "STT 호스트 부트 볼륨 (GB). conversations/ 로컬 버퍼는 24h 후 정리."
  type        = number
  default     = 50
}

# ============================================
# Daglo (외부 STT 서비스)
# ============================================
variable "daglo_api_key" {
  description = "Daglo API Key (인스턴스 간 공유 OK — docs § D4)."
  type        = string
  sensitive   = true
}

variable "daglo_server" {
  # Daglo 코드(app/daglo_vosk_server.py:717)는 `grpc.secure_channel(host, creds)`로
  # 호출 — 포트 명시 안 하면 TLS default(443). 운영 환경 검증된 값은 포트 없는
  # `apis.daglo.ai`. Dockerfile ARG default는 9081로 박혀있지만 실 운영에선 env_file이
  # override하므로 이 default가 진짜 운영 값.
  description = "Daglo gRPC 서버 주소. grpc TLS default 포트(443) 사용."
  type        = string
  default     = "apis.daglo.ai"
}

variable "stt_callback_secret" {
  description = "sidecar → Campfire callback HMAC-SHA256 공유 시크릿 (랜덤 32바이트 hex). 운영 .env의 STT_CALLBACK_SECRET과 동일 값."
  type        = string
  sensitive   = true
}

variable "campfire_api_url" {
  description = "Campfire 외부 URL (sidecar uploader가 callback POST 보낼 base URL)."
  type        = string
  default     = "https://152.70.246.166"
}

# ============================================
# OCI Object Storage (sidecar uploader가 OCI S3-compat 엔드포인트로 업로드)
# ============================================
variable "oci_namespace" {
  description = "OCI Object Storage namespace (예: cnjym6jpawby)"
  type        = string
  sensitive   = true
}

variable "oci_bucket" {
  description = "OCI Object Storage bucket (STT JSON 저장)"
  type        = string
  default     = "campfire-uploads"
}

variable "oci_access_key" {
  description = "OCI Object Storage S3-compatible access key"
  type        = string
  sensitive   = true
}

variable "oci_secret_key" {
  description = "OCI Object Storage S3-compatible secret key"
  type        = string
  sensitive   = true
}
