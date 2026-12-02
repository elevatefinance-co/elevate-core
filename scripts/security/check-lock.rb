# frozen_string_literal: true
require_relative 'ruby-runtime'
RubyRuntime.check!

require 'json'
require 'psych'
require 'set'
require 'uri'

DEPENDENCY_GROUPS = %w[dependencies optionalDependencies devDependencies].freeze

def read_utf8(path)
  text = File.binread(path).force_encoding(Encoding::UTF_8)
  abort 'Invalid UTF-8 in package metadata or lockfile' unless text.valid_encoding?
  text
end

def mapping(value)
  abort 'Malformed lockfile or manifest mapping' unless value.is_a?(Hash)
  value
end

# Psych.safe_load otherwise reads just the first YAML document.
# Reject duplicate keys before conversion so an overwritten graph cannot disappear.
def read_documents
  raw = read_utf8('pnpm-lock.yaml')
  nodes = Psych.parse_stream(raw).children
  abort 'Expected one project document or a manager document followed by the project' unless (1..2).cover?(nodes.size)
  lines = raw.lines
  nodes.each_with_index.map do |document, index|
    pending = [document.root]
    until pending.empty?
      node = pending.pop
      abort 'Unsupported YAML node, tag or anchor in lockfile' if !node || node.tag || node.alias? || (node.respond_to?(:anchor) && node.anchor)
      if node.mapping?
        keys = node.children.each_slice(2).map do |key, _|
          abort 'Lockfile mappings require scalar keys' unless key.scalar?
          key.value
        end
        abort 'Duplicate YAML mapping key in lockfile' unless keys.uniq.size == keys.size
      end
      pending.concat(node.children) if node.children
    end
    first = index.zero? ? 0 : document.start_line
    after = nodes[index + 1]&.start_line || lines.size
    text = lines[first...after].join
    [mapping(Psych.safe_load(text, aliases: false)), text, first]
  end
end

def importer_directories(workspace)
  patterns = workspace.fetch('packages', [])
  abort 'Invalid workspace package patterns' unless patterns.is_a?(Array)
  included = Set['.']
  excluded = Set.new
  patterns.each do |entry|
    abort 'Invalid workspace package pattern' unless entry.is_a?(String)
    pattern = entry.delete_prefix('!')
    abort 'Workspace pattern must be relative to this checkout' if pattern.empty? || pattern.start_with?('/') || pattern.split('/').include?('..')
    group = entry.start_with?('!') ? excluded : included
    Dir.glob(File.join(pattern, 'package.json'), File::FNM_EXTGLOB).each do |file|
      abort 'Workspace manifest outside checkout' unless File.realpath(file).start_with?(Dir.pwd + '/')
      group << File.dirname(file).delete_prefix('./')
    end
  end
  (included - excluded).add('.')
end

def registry_integrity(resolution)
  keys = resolution.keys - %w[integrity tarball]
  abort 'Non-registry package resolution requires review' unless keys.empty?
  sri = resolution.fetch('integrity')
  abort 'Missing registry SHA-512 integrity' unless sri.is_a?(String) && sri.start_with?('sha512-')
  digest = sri.delete_prefix('sha512-').unpack1('m0')
  abort 'Invalid registry SHA-512 integrity' unless digest.bytesize == 64 && sri == 'sha512-' + [digest].pack('m0')
  if resolution.key?('tarball')
    url = URI.parse(resolution.fetch('tarball'))
    abort 'Unapproved registry tarball' unless url.scheme == 'https' && url.host == 'registry.npmjs.org' && url.port == 443 && !url.userinfo && !url.query && !url.fragment
  end
  digest
end

def validate_graph(lock)
  abort 'Unsupported lockfile version' unless lock.fetch('lockfileVersion') == '9.0'
  packages = mapping(lock.fetch('packages'))
  snapshots = mapping(lock.fetch('snapshots'))
  packages.each do |identity, record|
    abort 'Invalid registry package identity' unless identity.is_a?(String) && identity.match?(%r{\A(?:@[\w.-]+/)?[\w.-]+@\d+\.\d+\.\d+(?:[-+][\w.+-]+)?\z})
    registry_integrity(mapping(mapping(record).fetch('resolution')))
  end
  bases = snapshots.keys.map { |id| id.is_a?(String) && id.split('(', 2).first }
  abort 'Package metadata and snapshots disagree' unless bases.to_set == packages.keys.to_set
  snapshots
end

def resolve_snapshot(snapshots, name, reference, alias_allowed: true)
  abort 'Invalid dependency reference' unless name.is_a?(String) && reference.is_a?(String) && !reference.empty?
  direct = name + '@' + reference
  return direct if snapshots.key?(direct)
  return reference if alias_allowed && snapshots.key?(reference)
  abort 'Dependency reference has no matching registry snapshot'
end

def check_reachability(snapshots, roots)
  reached = Set.new
  pending = roots.dup
  until pending.empty?
    identity = pending.pop
    next unless reached.add?(identity)
    record = mapping(snapshots.fetch(identity))
    %w[dependencies optionalDependencies].each do |group|
      mapping(record.fetch(group, {})).each do |name, version|
        pending << resolve_snapshot(snapshots, name, version)
      end
    end
  end
  abort 'Unreachable registry snapshots in lockfile' unless reached.size == snapshots.size
end

def check_project(lock, workspace)
  snapshots = validate_graph(lock)
  importers = mapping(lock.fetch('importers'))
  directories = importer_directories(workspace)
  abort 'Missing or unexpected workspace importer' unless importers.keys.to_set == directories
  abort 'Project overrides differ from the workspace' unless lock.fetch('overrides', {}) == workspace.fetch('overrides', {})
  roots = []
  importers.each do |directory, importer|
    mapping(importer)
    abort 'Unexpected dependency groups in project importer' unless (importer.keys - DEPENDENCY_GROUPS).empty?
    manifest = mapping(JSON.parse(read_utf8(File.join(directory, 'package.json'))))
    DEPENDENCY_GROUPS.each do |group|
      declared = mapping(manifest.fetch(group, {}))
      locked = mapping(importer.fetch(group, {}))
      specifiers = locked.transform_values { |entry| mapping(entry).fetch('specifier') }
      abort "Manifest and lockfile disagree in #{group}" unless declared == specifiers
      locked.each do |name, entry|
        reference = entry.fetch('version')
        specifier = entry.fetch('specifier')
        abort 'Invalid direct dependency reference' unless reference.is_a?(String) && specifier.is_a?(String)
        if reference.start_with?('link:')
          target = File.expand_path(reference.delete_prefix('link:'), directory)
          permitted = directories.any? { |dir| File.expand_path(dir) == target }
          abort 'Unapproved local workspace dependency' unless permitted && specifier.start_with?('workspace:', 'link:')
        elsif specifier.start_with?('npm:')
          target = %r{\Anpm:((?:@[\w.-]+/)?[\w.-]+)(?:@(.+))?\z}.match(specifier)
          abort 'Invalid registry alias in manifest' unless target && reference.start_with?(target[1] + '@') && snapshots.key?(reference)
          roots << reference
        else
          abort 'Non-registry manifest specifier requires review' if specifier.match?(%r{(?:\A(?:[a-z][\w+.-]*:|[./])|/)})
          if specifier.match?(/\A\d+\.\d+\.\d+(?:[-+][\w.+-]+)?\z/) && reference.split('(', 2).first != specifier
            abort 'Exact dependency version differs from its manifest pin'
          end
          roots << resolve_snapshot(snapshots, name, reference, alias_allowed: false)
        end
      end
    end
  end
  check_reachability(snapshots, roots)
end

def check_manager(lock, pin)
  snapshots = validate_graph(lock)
  abort 'Unsupported manager document sections' unless (lock.keys - %w[lockfileVersion importers packages snapshots]).empty?
  expected = { 'pnpm' => { 'specifier' => pin[1], 'version' => pin[1] } }
  tool_importer = mapping(lock.fetch('importers'))
  abort 'Invalid package manager importer' unless tool_importer.keys == ['.']
  root = mapping(tool_importer.fetch('.'))
  abort 'Unexpected package manager importer configuration' unless (root.keys - %w[configDependencies packageManagerDependencies]).empty? && mapping(root.fetch('configDependencies', {})).empty?
  abort 'Package manager lock and manifest pin differ' unless root.fetch('packageManagerDependencies') == expected
  identity = 'pnpm@' + pin[1]
  package = mapping(lock.fetch('packages').fetch(identity))
  digest = registry_integrity(mapping(package.fetch('resolution')))
  abort 'Package manager tarball differs from manifest SHA-512' unless pin[2] && digest.unpack1('H*') == pin[2]
  check_reachability(snapshots, [identity])
end

def write_scanner_input(directory, kind, doc)
  target = File.join(directory, kind)
  Dir.mkdir(target, 0o700)
  File.open(File.join(target, 'pnpm-lock.yaml'), File::WRONLY | File::CREAT | File::EXCL | File::BINARY, 0o600) do |file|
    # Preserve original line coordinates when SARIF points back to the tracked lock.
    file.write("\n" * doc[2])
    file.write(doc[1])
  end
end

def check_installed!(workspace)
  allowed = workspace.fetch('allowBuilds', {}).select { |_, approved| approved == true }.keys
  virtual = 'node_modules/.pnpm'
  manifests = Dir.glob("#{virtual}/*/node_modules/{*,@*/*}/package.json")
  abort 'No installed package metadata in the pnpm virtual store' if manifests.empty?
  reviewed = manifests.map { |file| File.realpath(file) }.uniq
  reviewed.each do |file|
    manifest = JSON.parse(read_utf8(file))
    hooks = manifest.fetch('scripts', {}).keys & %w[preinstall install postinstall]
    native = File.file?(File.join(File.dirname(file), 'binding.gyp'))
    next if hooks.empty? && !native
    abort "Review install behavior of #{manifest.fetch('name')}@#{manifest.fetch('version')}" unless allowed.include?(manifest.fetch('name'))
  end
  puts "Checked #{reviewed.size} installed package manifests."
end

begin
  scanner_dir = ARGV[1] if ARGV.size == 2 && ARGV.first == '--scanner-inputs'
  abort 'Usage: check-lock.rb [--installed | --scanner-inputs DIRECTORY]' unless ARGV.empty? || ARGV == ['--installed'] || scanner_dir
  workspace = mapping(Psych.safe_load(read_utf8('pnpm-workspace.yaml'), aliases: false))
  manifest = mapping(JSON.parse(read_utf8('package.json')))
  pin = /\Apnpm@(\d+\.\d+\.\d+)(?:\+sha512\.([0-9a-f]{128}))?\z/.match(manifest.fetch('packageManager'))
  abort 'Expected an exact pnpm packageManager pin' unless pin
  documents = read_documents
  expected_count = pin[1].split('.').first.to_i >= 12 ? 2 : 1
  abort 'Missing or unexpected package manager lockfile document for this manifest' unless documents.size == expected_count
  if expected_count == 2
    abort 'Unreviewed workspace configuration dependencies' unless mapping(workspace.fetch('configDependencies', {})).empty?
    check_manager(documents.first[0], pin)
  end
  check_project(documents.last[0], workspace)
  check_installed!(workspace) if ARGV == ['--installed']
  if scanner_dir
    write_scanner_input(scanner_dir, 'project', documents.last)
    write_scanner_input(scanner_dir, 'package-manager', documents.first) if expected_count == 2
  end
  puts "Checked #{documents.last[0].fetch('packages').size} project registry packages."
  puts "Checked #{documents.first[0].fetch('packages').size} package-manager registry packages and the manifest pin." if expected_count == 2
rescue Psych::Exception, JSON::ParserError, ArgumentError, TypeError, KeyError, SystemCallError, URI::InvalidURIError
  abort 'Malformed or unreadable manifest, lockfile, registry resolution or scanner destination'
end
