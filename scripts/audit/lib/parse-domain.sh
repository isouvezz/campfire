#!/usr/bin/env bash
# Parse YAML frontmatter from plans/domains/<domain>.md and export shell vars.

parse_domain() {
  local file="$1"
  # Frontmatter is delimited by ---. Body starts after the second ---.
  local fm
  fm=$(awk '/^---$/{c++; next} c==1 {print}' "$file")

  DOMAIN_PACKAGE=$(echo "$fm" | grep -E '^package:' | sed 's/^package: *//' | tr -d '"')
  DOMAIN_PATHS=$(echo "$fm" | awk '/^paths:/{flag=1;next} /^[a-z]+:/{flag=0} flag {print}' | sed 's/^[[:space:]]*-[[:space:]]*//' | tr '\n' ',' | sed 's/,$//')
  DOMAIN_PAGES=$(echo "$fm" | awk '/^pages:/{flag=1;next} /^[a-z]+:/{flag=0} flag {print}' | sed 's/^[[:space:]]*-[[:space:]]*//' | tr '\n' ',' | sed 's/,$//')

  export DOMAIN_PACKAGE DOMAIN_PATHS DOMAIN_PAGES
}
