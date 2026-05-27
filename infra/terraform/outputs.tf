output "instance_public_ip" {
  description = "서버 Public IP — 이 IP로 접속"
  value       = oci_core_instance.campfire.public_ip
}

# --- managed PostgreSQL (db.tf) ---
output "db_connection_detail" {
  description = "managed PG 접속 상세(엔드포인트 FQDN/IP). DATABASE_URL/DIRECT_URL 구성에 사용."
  value       = data.oci_psql_db_system_connection_detail.campfire
  sensitive   = true
}

output "instance_id" {
  description = "인스턴스 OCID"
  value       = oci_core_instance.campfire.id
}

output "ssh_command" {
  description = "SSH 접속 명령어"
  value       = "ssh ubuntu@${oci_core_instance.campfire.public_ip}"
}

output "app_url" {
  description = "Campfire 접속 URL"
  value       = "http://${oci_core_instance.campfire.public_ip}"
}

output "livekit_url" {
  description = "LiveKit WebSocket URL"
  value       = "ws://${oci_core_instance.campfire.public_ip}:7880"
}

output "oci_storage_namespace" {
  description = "OCI Object Storage Namespace"
  value       = data.oci_objectstorage_namespace.ns.namespace
}

output "oci_storage_bucket" {
  description = "OCI Object Storage Bucket Name"
  value       = oci_objectstorage_bucket.uploads.name
}

output "oci_storage_url" {
  description = "OCI Object Storage Public URL"
  value       = "https://objectstorage.${var.region}.oraclecloud.com/n/${data.oci_objectstorage_namespace.ns.namespace}/b/campfire-uploads/o/"
}

# ============================================
# Egress 호스트 (Phase 1+)
# ============================================
output "egress_public_ips" {
  description = "Egress 호스트 public IP 목록 (count 순)"
  value       = oci_core_instance.egress[*].public_ip
}

output "egress_private_ips" {
  description = "Egress 호스트 private IP 목록 (prometheus targets / 운영 디버깅용)"
  value       = oci_core_instance.egress[*].private_ip
}

output "egress_ssh_commands" {
  description = "Egress 호스트별 SSH 접속 명령"
  value       = [for ip in oci_core_instance.egress[*].public_ip : "ssh ubuntu@${ip}"]
}

# ============================================
# LiveKit 호스트 (Phase 2.0+)
# ============================================
output "livekit_public_ips" {
  description = "LiveKit 호스트 public IP 목록 (SSH 접속용)"
  value       = oci_core_instance.livekit[*].public_ip
}

output "livekit_private_ips" {
  description = "LiveKit 호스트 private IP 목록 (deploy.sh의 LIVEKIT_PRIVATE_IPS 환경 변수로 사용)"
  value       = oci_core_instance.livekit[*].private_ip
}

output "livekit_ssh_commands" {
  description = "LiveKit 호스트별 SSH 접속 명령"
  value       = [for ip in oci_core_instance.livekit[*].public_ip : "ssh ubuntu@${ip}"]
}

# ============================================
# Load Test Generator 호스트
# ============================================
output "loadtest_generator_public_ips" {
  description = "Load test generator 호스트 public IP (lk perf load-test 실행 위치)"
  value       = oci_core_instance.loadtest_generator[*].public_ip
}

output "loadtest_generator_private_ips" {
  description = "Load test generator private IP (운영 livekit-1 내부 통신용)"
  value       = oci_core_instance.loadtest_generator[*].private_ip
}

output "loadtest_generator_ssh_commands" {
  description = "Load test generator SSH 접속 명령"
  value       = [for ip in oci_core_instance.loadtest_generator[*].public_ip : "ssh ubuntu@${ip}"]
}

# ============================================
# STT 호스트 (docs/stt-pipeline.md Phase 1)
# ============================================
output "stt_public_ips" {
  description = "STT 호스트 public IP — DNS A 레코드(stt.campfire.likelion.net) 매핑 + STT_DAGLO_POOL url에 사용"
  value       = oci_core_instance.stt[*].public_ip
}

output "stt_private_ips" {
  description = "STT 호스트 private IP (프로메테우스/디버깅)"
  value       = oci_core_instance.stt[*].private_ip
}

output "stt_ssh_commands" {
  description = "STT 호스트별 SSH 접속 명령"
  value       = [for ip in oci_core_instance.stt[*].public_ip : "ssh ubuntu@${ip}"]
}
