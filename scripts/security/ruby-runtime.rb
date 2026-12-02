# frozen_string_literal: true

module RubyRuntime
  MINIMUM_PATCH = { '3.3' => 14, '3.4' => 13, '4.0' => 10 }.freeze

  def self.supported?(version, patchlevel)
    major, minor, patch = version.split('.')
    minimum = MINIMUM_PATCH[[major, minor].join('.')]
    !minimum.nil? && patchlevel >= 0 && !patch.nil? && patch.to_i >= minimum
  end

  def self.check!
    return if RUBY_ENGINE == 'ruby' && supported?(RUBY_VERSION, RUBY_PATCHLEVEL)

    abort 'Install the supported Ruby patch from .ruby-version for the repository security checks.'
  end
end
