required_node=$(cat .nvmrc) || return 1
case "$required_node" in
  ''|*[!0-9.]*) printf 'Invalid exact Node version in .nvmrc.\n' >&2; return 1 ;;
esac
nvm_node_bin="${NVM_DIR:-$HOME/.nvm}/versions/node/v$required_node/bin"
if [ -x "$nvm_node_bin/node" ]; then
  PATH="$nvm_node_bin:$PATH"
fi
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
effective_node=$(node -p 'process.versions.node') || return 1
if [ "$effective_node" != "$required_node" ]; then
  printf 'Repository checks require Node %s. The active version is %s.\n' "$required_node" "$effective_node" >&2
  return 1
fi
