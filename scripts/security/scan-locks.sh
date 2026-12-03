#!/usr/bin/env bash
set -euo pipefail

umask 077
scan_dir=$(mktemp -d "${RUNNER_TEMP:?}/elevate-osv.XXXXXXXX")
trap 'rm -rf -- "$scan_dir"' EXIT
ruby --disable-gems scripts/security/check-lock.rb --scanner-inputs "$scan_dir"
lockfiles=("--lockfile=$scan_dir/project/pnpm-lock.yaml")
if [[ -f "$scan_dir/package-manager/pnpm-lock.yaml" ]]; then
  lockfiles+=("--lockfile=$scan_dir/package-manager/pnpm-lock.yaml")
fi

scanner="$scan_dir/osv-scanner"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' https://github.com/google/osv-scanner/releases/download/v2.7.1/osv-scanner_linux_amd64 -o "$scanner"
echo "fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8  $scanner" | sha256sum --check
chmod 700 "$scanner"
status=0
"$scanner" scan source --offline --download-offline-databases --format=sarif --output="$scan_dir/results.sarif" "${lockfiles[@]}" || status=$?

if [[ -s "$scan_dir/results.sarif" ]]; then
  # Keep code-scanning links on the real, line-aligned repository lockfile.
  ruby --disable-gems -rjson -rpathname -ruri - "$scan_dir" <<'RUBY'
dir = Pathname(ARGV.fetch(0)).expand_path
raw = File.binread(dir + 'results.sarif').force_encoding(Encoding::UTF_8)
abort 'Invalid UTF-8 in OSV SARIF output' unless raw.valid_encoding?
report = JSON.parse(raw)
paths = %w[project package-manager].flat_map do |kind|
  input = dir + kind + 'pnpm-lock.yaml'
  raw = [input.to_s, input.relative_path_from(Pathname.pwd).to_s]
  raw + raw.map { |p| URI::DEFAULT_PARSER.escape(p) }
end.uniq.sort_by { |p| -p.size }
paths = paths.map { |p| 'file://' + p } + paths
pattern = Regexp.union(paths)
rewrite = lambda do |value|
  case value
  when Hash then value.transform_values { |item| rewrite.call(item) }
  when Array then value.map { |item| rewrite.call(item) }
  when String then value.gsub(pattern, 'pnpm-lock.yaml')
  else value
  end
end
abort 'Malformed OSV SARIF output' unless report.is_a?(Hash) && report['runs'].is_a?(Array)
File.binwrite('results.sarif', JSON.generate(rewrite.call(report)))
RUBY
elif (( status == 0 )); then
  echo 'OSV completed without a SARIF report' >&2
  exit 2
fi
exit "$status"
