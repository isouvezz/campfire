# ============================================
# Campfire Load Test Generator Host
#
# 부하 테스트 전용 client 호스트. 운영(livekit-1)과 분리된 외부 generator로
# `lk perf load-test`를 실행해 livekit-1 capacity를 정확히 측정한다.
#
# 운영 가설: 측정 generator를 측정 대상과 같은 머신에 두면 client 부하가 server
# CPU 측정에 섞임 (Sprint 3 follow-up). 별 호스트로 분리.
#
# Always Free 한도 내 (A1.Flex 4 OCPU / 24 GB) — 비용 0.
# 기본 count=0 → 명시적으로 var.loadtest_generator_count=1 설정해야 생성.
#
# 호스트 이름 규약: instance-prod-campfire-loadtest-{N} (1-based).
# spec: docs/runbook/loadtest-generator-vm.md
# ============================================

resource "oci_core_instance" "loadtest_generator" {
  count               = var.loadtest_generator_count
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  compartment_id      = var.compartment_ocid
  shape               = var.loadtest_generator_shape
  display_name        = "instance-prod-campfire-loadtest-${count.index + 1}"

  shape_config {
    ocpus         = var.loadtest_generator_ocpus
    memory_in_gbs = var.loadtest_generator_memory_gb
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = var.loadtest_generator_boot_volume_gb
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.campfire.id
    assign_public_ip = true
    display_name     = "campfire-loadtest-${count.index + 1}-vnic"
    hostname_label   = "campfire-loadtest-${count.index + 1}"
  }

  metadata = {
    ssh_authorized_keys = file(pathexpand(var.ssh_public_key_path))
  }

  freeform_tags = {
    project = "campfire"
    env     = "loadtest"
    role    = "loadtest-generator"
  }

  # livekit_hosts와 동일 패턴 — 운영 중 인스턴스 보호.
  lifecycle {
    ignore_changes = [
      source_details,
      metadata,
    ]
  }
}
