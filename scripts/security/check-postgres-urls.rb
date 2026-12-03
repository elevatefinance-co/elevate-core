# frozen_string_literal: true

require 'open3'

module PostgresUrls
  URL_SCHEME = 'postgres(ql)?://'
  URL_BODY = %r{\bpostgres(?:ql)?://([^\s'"\x60<>\\]+)}in
  USERINFO_PASSWORD = %r{\A[^:@/?#]*:[^@/?#]+@}n
  QUERY_PASSWORD = /[?&]password=[^&#]+/in
  OBJECT_ID = /\A(?:[0-9a-f]{40}|[0-9a-f]{64})\z/

  def self.git(*args, allowed: [0])
    output, status = Open3.capture2('git', *args)
    abort 'Could not inspect Git content for PostgreSQL credentials.' unless allowed.include?(status.exitstatus)
    output
  end

  def self.credentials?(line)
    line.scan(URL_BODY).any? do |(body)|
      USERINFO_PASSWORD.match?(body) || QUERY_PASSWORD.match?(body)
    end
  end

  def self.inspect_blob(entry, path)
    clean = true
    Open3.popen2('git', 'cat-file', 'blob', entry) do |stdin, content, process|
      stdin.close
      content.binmode
      content.each_line.with_index(1) do |line, number|
        next unless credentials?(line)

        warn "#{path.dump}:#{number}: PostgreSQL URL contains an inline password"
        clean = false
      end
      abort 'Could not read a Git blob for PostgreSQL credential inspection.' unless process.value.success?
    end
    clean
  end

  def self.staged
    changed = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split("\0")
    paths = git('grep', '--cached', '-z', '-I', '-l', '-i', '-E', URL_SCHEME, allowed: [0, 1]).split("\0")
    (changed & paths).map { |path| inspect_blob(":#{path}", path) }.all?
  end

  def self.tree(revision)
    commit = git('rev-parse', '--verify', '--end-of-options', "#{revision}^{commit}").strip
    matches = git('grep', '-z', '-I', '-l', '-i', '-E', URL_SCHEME, commit, allowed: [0, 1])
    matches.split("\0").map do |entry|
      inspect_blob(entry, entry.split(':', 2).fetch(1))
    end.all?
  end

  def self.outgoing(lines)
    commits = lines.flat_map do |line|
      _, local_oid, _, remote_oid = line.split
      abort 'Unexpected Git pre-push input.' unless OBJECT_ID.match?(local_oid) && OBJECT_ID.match?(remote_oid)
      next [] if local_oid.match?(/\A0+\z/)

      exclusions = []
      if !remote_oid.match?(/\A0+\z/) &&
         system('git', 'cat-file', '-e', "#{remote_oid}^{commit}", out: File::NULL, err: File::NULL)
        exclusions << "^#{remote_oid}"
      end
      git('rev-list', "#{local_oid}^{commit}", *exclusions).split
    end
    commits.uniq.all? { |commit| tree(commit) }
  end

  def self.run(args)
    case args
    in ['--staged'] then staged
    in ['--push'] then outgoing($stdin.each_line)
    in ['--tree', revision] then tree(revision)
    else abort 'Usage: check-postgres-urls.rb --staged | --push | --tree <revision>'
    end
  end
end

exit(PostgresUrls.run(ARGV)) if $PROGRAM_NAME == __FILE__
