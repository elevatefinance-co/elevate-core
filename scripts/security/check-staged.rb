# frozen_string_literal: true
require 'open3'

module StagedContent
  EXTENSIONS = %w[ts js mjs cjs json yml yaml md rb sh].freeze

  def self.inspect_file(path, input)
    problems = []
    input.each_line.with_index(1) do |line, number|
      if /[^\x09\x0a\x0d\x20-\x7e]/n.match?(line)
        problems << "Non-printable or non-ASCII text at line #{number}"
      end
      break if problems.length >= 5
    end
    problems
  end

  def self.run
    paths, status = Open3.capture2('git', 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
    return false unless status.success?
    clean = true
    paths.split("\0").each do |path|
      next if path.start_with?('packages/core/test/')
      next unless EXTENSIONS.include?(File.extname(path).delete_prefix('.'))
      problems = []
      Open3.popen2('git', 'cat-file', 'blob', ':' + path) do |stdin, content, process|
        stdin.close
        content.binmode
        problems = inspect_file(path, content)
        while content.read(64 * 1024)
        end
        return false unless process.value.success?
      end
      problems.each { |problem| warn "#{path.dump} - #{problem}" }
      clean = false unless problems.empty?
    end
    clean
  end
end

if $PROGRAM_NAME == __FILE__
  require_relative 'ruby-runtime'
  RubyRuntime.check!
  exit(StagedContent.run ? 0 : 1)
end
