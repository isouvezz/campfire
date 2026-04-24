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
  description = "OCPU 수 (A1.Flex: 최대 4 무료)"
  type        = number
  default     = 2
}

variable "instance_memory_gb" {
  description = "메모리 GB (A1.Flex: OCPU당 6GB, 최대 24GB 무료)"
  type        = number
  default     = 12
}

variable "instance_name" {
  description = "VM 인스턴스 이름"
  type        = string
  default     = "campfire-server"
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
