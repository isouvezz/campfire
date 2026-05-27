# Terraform 원격 state 저장 전용 버킷 (versioning ON — state 이력/복구).
# ⚠️ 이 버킷은 terraform 자신의 state를 담는다. terraform으로 destroy 금지.
resource "oci_objectstorage_bucket" "tfstate" {
  compartment_id = var.compartment_ocid
  namespace      = data.oci_objectstorage_namespace.ns.namespace
  name           = "campfire-tfstate"
  versioning     = "Enabled"
  access_type    = "NoPublicAccess"
}
