output "instance_public_ip" {
  description = "서버 Public IP — 이 IP로 접속"
  value       = oci_core_instance.campfire.public_ip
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
