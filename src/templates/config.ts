/** lore.config.yaml as written by \`lore init\`. */
export const CONFIG_TEMPLATE = `workspace: {{workspace}}
members:
{{members}}
stale_after_days: 60             # not reviewed for longer than this: shown as stale
question_sla_days: 7
check:
  strong_match_threshold: 0.65
  max_results: 5
lint:
  require_sources: true          # true: missing sources are errors. false: warnings
  require_confidence: true       # true: missing confidence tags are errors. false: warnings
sync:
  remote: origin
  branch: {{branch}}
  auto_push: true
notifications:                   # what "lore notify" sends, see docs/notifications.md
  slack_webhook: null            # a password: set LORE_SLACK_WEBHOOK instead
  mute: {}                       # handle: all, or handle: [topic, topic]
`;
