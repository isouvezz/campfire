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

output "vcn_reused" {
  description = "참조한 운영 VCN (확인용)"
  value       = data.oci_core_vcns.campfire.virtual_networks[0].display_name
}

output "subnet_reused" {
  description = "참조한 운영 subnet (확인용)"
  value       = data.oci_core_subnets.campfire.subnets[0].display_name
}
