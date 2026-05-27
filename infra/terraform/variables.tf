# ============================================
# OCI 인증 정보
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
  description = "OCI API Key Fingerprint (콘솔에서 API 키 추가 시 표시)"
  type        = string
}

variable "api_private_key_path" {
  description = "OCI API Signing Key PEM 파일 경로 (예: ~/.oci/campfire_api_key.pem)"
  type        = string
}

variable "region" {
  description = "OCI 리전 (예: ap-seoul-1, ap-chuncheon-1)"
  type        = string
}

variable "compartment_ocid" {
  description = "리소스를 생성할 Compartment OCID (root tenancy도 가능)"
  type        = string
}

# ============================================
# SSH 접속
# ============================================
variable "ssh_public_key_path" {
  description = "VM 접속용 SSH 공개키 경로 (예: ~/.ssh/id_rsa.pub)"
  type        = string
  default     = "~/.ssh/id_rsa.pub"
}

# ============================================
# 인스턴스 설정
# ============================================
variable "instance_shape" {
  description = "VM Shape (ARM: VM.Standard.A1.Flex, AMD: VM.Standard.E2.1.Micro)"
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "instance_ocpus" {
  description = "OCPU 수 (A1.Flex). 앱 티어 스케일업(2026-05-27): web×2/api×2 레플리카 수용 위해 8."
  type        = number
  default     = 8
}

variable "instance_memory_gb" {
  description = "메모리 GB (A1.Flex: OCPU당 6GB). 8 OCPU → 48GB."
  type        = number
  default     = 48
}

variable "instance_name" {
  description = "Web/main VM 인스턴스 이름 (네이밍 정책 instance-prod-campfire-{role}-{N})"
  type        = string
  default     = "instance-prod-campfire-web-1"
}

variable "boot_volume_gb" {
  description = "부트 볼륨 크기 (GB)"
  type        = number
  default     = 50
}

# ============================================
# 네트워크
# ============================================
variable "vcn_cidr" {
  description = "VCN CIDR 블록"
  type        = string
  default     = "10.0.0.0/16"
}

variable "subnet_cidr" {
  description = "Public Subnet CIDR 블록"
  type        = string
  default     = "10.0.1.0/24"
}

# ============================================
# managed PostgreSQL (db.tf) — DB 분리
# ============================================
variable "db_subnet_cidr" {
  description = "DB 전용 private subnet CIDR (앱 subnet과 겹치지 않게)"
  type        = string
  default     = "10.0.2.0/24"
}

variable "db_pg_version" {
  description = "PostgreSQL 메이저 버전(스키마 기준 16)"
  type        = string
  default     = "16"
}

variable "db_shape" {
  description = "managed PG flex shape. OCI가 OCPU/메모리를 붙여 확장(.4.32GB)하므로, state drift(강제 재생성) 방지를 위해 확장형 그대로 사용."
  type        = string
  default     = "PostgreSQL.VM.Standard.E5.Flex.4.32GB"
}

variable "db_instance_count" {
  description = "노드 수 — HA는 2 이상"
  type        = number
  default     = 2
}

variable "db_ocpu_count" {
  description = "노드당 OCPU"
  type        = number
  default     = 4
}

variable "db_memory_gbs" {
  description = "노드당 메모리(GB)"
  type        = number
  default     = 32
}

variable "db_storage_iops" {
  description = "스토리지 IOPS(용량/shape에 맞춰 산정 — apply 전 OCI 권장값 확인)"
  type        = number
  default     = 75000
}

variable "db_admin_username" {
  description = "managed PG 관리자 계정명"
  type        = string
  default     = "campfire_admin"
}

variable "db_admin_password" {
  description = "managed PG 관리자 비밀번호 (민감 — tfvars에만, 커밋 금지)"
  type        = string
  sensitive   = true
}

# ============================================
# Egress 워커 호스트 (ADR-007 Phase 1)
# ============================================
variable "egress_worker_count" {
  description = "Egress 전용 호스트 수. Phase 1: 1, Phase 2(N대): 2+. default 0이면 prov 안 함"
  type        = number
  default     = 0
}

variable "egress_instance_shape" {
  description = "Egress 호스트 shape"
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "egress_instance_ocpus" {
  description = "Egress 호스트 OCPU. spec 24 OCPU + 8 동시 녹화 capacity"
  type        = number
  default     = 24
}

variable "egress_instance_memory_gb" {
  description = "Egress 호스트 메모리 (GB). Chrome 8 instances ~20GB + headroom"
  type        = number
  default     = 32
}

variable "egress_boot_volume_gb" {
  description = "Egress 호스트 부트 볼륨 (GB). 녹화는 OCI bucket 직통 streaming이라 작아도 OK"
  type        = number
  default     = 50
}

# ============================================
# LiveKit / OCI Storage (egress 컨테이너 환경변수로 주입)
# 메인 서버의 .env와 동일 값 사용. 별도 secrets 관리는 follow-up.
# ============================================
variable "livekit_api_key" {
  description = "LiveKit API Key (메인 서버 .env와 동일)"
  type        = string
  sensitive   = true
}

variable "livekit_api_secret" {
  description = "LiveKit API Secret (메인 서버 .env와 동일)"
  type        = string
  sensitive   = true
}

variable "oci_namespace" {
  description = "OCI Object Storage namespace"
  type        = string
  sensitive   = true
}

variable "oci_bucket" {
  description = "OCI Object Storage bucket (녹화 저장)"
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

# ============================================
# LiveKit (SFU) 호스트 (ADR-005 Phase 2.0, Sprint 2)
# ============================================
variable "livekit_host_count" {
  type        = number
  default     = 1
  description = "LiveKit SFU 호스트 수. 현재 1대 운영. 부하 증가 시 2-3으로 상향 → terraform apply → docs/runbook/livekit-add-node.md 절차 진행."
}

variable "livekit_instance_shape" {
  description = "LiveKit 호스트 shape"
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "livekit_instance_ocpus" {
  description = "LiveKit 호스트 OCPU. spec 16 OCPU + 1000 동접 capacity"
  type        = number
  default     = 16
}

variable "livekit_instance_memory_gb" {
  description = "LiveKit 호스트 메모리 (GB). 1000 동접 + simulcast/dynacast"
  type        = number
  default     = 64
}

variable "livekit_boot_volume_gb" {
  description = "LiveKit 호스트 부트 볼륨 (GB)"
  type        = number
  default     = 50
}

variable "app_url" {
  # LiveKit webhook은 이 도메인의 /api/v1/livekit/webhook 으로 POST → nginx → web 레플리카(LB).
  # web×2 스케일업(2026-05-27) 후 web 호스트 포트가 사라지므로, 사설 IP:3000 직결이 아닌
  # nginx 인그레스(공개 도메인)를 가리켜야 한다. 사설 IP:3000으로 두면 스케일 시 webhook 끊김.
  description = "Campfire 외부 도메인 (LiveKit webhook url 등). 예: https://campfire.likelion.net"
  type        = string
  default     = "https://campfire.likelion.net"
}

# ============================================
# Load Test Generator 호스트 (일회성, 운영 capacity 검증용)
# spec: docs/runbook/loadtest-generator-vm.md
# ============================================
variable "loadtest_generator_count" {
  type        = number
  default     = 0
  description = "부하 테스트 generator 호스트 수. 기본 0(비활성). 부하 테스트 시 1로 설정 후 apply. 끝나면 다시 0으로 destroy 또는 인스턴스 STOP."
}

variable "loadtest_generator_shape" {
  description = "Load test generator 호스트 shape. Always Free A1.Flex 권장."
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "loadtest_generator_ocpus" {
  description = "Load test generator OCPU. 1000 publisher 시뮬에 4 OCPU 권장 (Always Free 무료 한도)."
  type        = number
  default     = 4
}

variable "loadtest_generator_memory_gb" {
  description = "Load test generator 메모리 (GB). lk publisher 1000개 × 20MB ≈ 20GB + 여유."
  type        = number
  default     = 24
}

variable "loadtest_generator_boot_volume_gb" {
  description = "Load test generator 부트 볼륨 (GB). lk CLI + 로그 저장."
  type        = number
  default     = 50
}

# ============================================
# STT 호스트 (docs/stt-pipeline.md Phase 1)
# ============================================
variable "stt_host_count" {
  type        = number
  default     = 0
  description = "STT(Daglo) 호스트 수. 기본 0(비활성). Phase 1: 1대 띄움. Phase 2 증설 시 N으로 상향."
}

variable "stt_instance_shape" {
  description = "STT 호스트 shape. A1.Flex 권장 (Always Free 한도 내)."
  type        = string
  default     = "VM.Standard.A1.Flex"
}

variable "stt_instance_ocpus" {
  description = "STT 호스트 OCPU. Daglo 컨테이너 1개당 ~1 OCPU, 헤드룸 포함 4."
  type        = number
  default     = 4
}

variable "stt_instance_memory_gb" {
  description = "STT 호스트 메모리 (GB). Daglo Python 프로세스 + nginx + sidecar."
  type        = number
  default     = 8
}

variable "stt_boot_volume_gb" {
  description = "STT 호스트 부트 볼륨 (GB). conversations/ 로컬 버퍼는 24h 후 정리."
  type        = number
  default     = 50
}

variable "daglo_api_key" {
  description = "Daglo API Key (인스턴스 간 공유 OK — docs § D4)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "daglo_server" {
  description = "Daglo gRPC 서버 주소."
  type        = string
  default     = "apis.daglo.ai:9081"
}

variable "stt_callback_secret" {
  description = "Daglo → Campfire callback HMAC-SHA256 공유 시크릿 (랜덤 32바이트 hex)."
  type        = string
  sensitive   = true
  default     = ""
}
