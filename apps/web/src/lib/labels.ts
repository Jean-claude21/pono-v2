import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';

/** Stable codes from the API, translated here (D-009). An unknown code shows as it is. */
const tables: Record<string, Record<string, () => string>> = {
  devPhase: {
    absent: m.dev_phase_absent,
    installing: m.dev_phase_installing,
    install_failed: m.dev_phase_install_failed,
    starting: m.dev_phase_starting,
    running: m.dev_phase_running,
    crashed: m.dev_phase_crashed,
    stopped: m.dev_phase_stopped,
  },
  visitsGap: {
    not_linked: m.visits_gap_not_linked,
    not_connected: m.visits_gap_not_connected,
    provider_refused: m.visits_gap_provider_refused,
  },
  kind_entry: {
    template: m.kind_entry_template,
    skill: m.kind_entry_skill,
  },
  scope: {
    pono: m.scope_pono,
    official: m.scope_official,
    private: m.scope_private,
    proposed: m.scope_proposed,
    shared: m.scope_shared,
    refused: m.scope_refused,
  },
  because: {
    template: m.because_template,
    safety_default: m.because_safety_default,
    chosen: m.because_chosen,
    turned_off: m.because_turned_off,
    not_chosen: m.because_not_chosen,
  },
  family: {
    safety: m.family_safety,
    opinion: m.family_opinion,
    design: m.family_design,
  },
  manifest: {
    present: m.manifest_present,
    proposed: m.manifest_proposed,
    invalid: m.manifest_invalid,
    missing: m.manifest_missing,
    unknown: m.manifest_unknown,
  },
  category: {
    free: m.category_free,
    services: m.category_services,
    commerce: m.category_commerce,
    software: m.category_software,
    tools: m.category_tools,
    presence: m.category_presence,
  },
  serverStatus: {
    provisioning: m.server_status_provisioning,
    running: m.server_status_running,
    waking: m.server_status_waking,
    sleeping: m.server_status_sleeping,
    stopped: m.server_status_stopped,
    failed: m.server_status_failed,
    released: m.server_status_released,
  },
  need: { required: m.need_required, recommended: m.need_recommended, optional: m.need_optional },
  connectionStatus: { expired: m.connection_expired, revoked: m.connection_revoked },
  level: {
    guided: m.level_short_guided,
    choosing: m.level_short_choosing,
    expert: m.level_short_expert,
  },
  plan: { free: m.plan_free, solo: m.plan_solo, pro: m.plan_pro },
  availability: {
    available: m.availability_available,
    coming_soon: m.availability_coming_soon,
    on_request: m.availability_on_request,
  },
  mode: { ask: m.mode_ask, auto: m.mode_auto, bypass: m.mode_bypass },
  verdict: { passed: m.verdict_passed, warned: m.verdict_warned, refused: m.verdict_refused },
  releaseStatus: {
    waiting: m.release_status_waiting,
    merged: m.release_status_merged,
    refused: m.release_status_refused,
    declined: m.release_status_declined,
    superseded: m.release_status_superseded,
    failed: m.release_status_failed,
  },
  guard: { secrets: m.guard_secrets, migrations: m.guard_migrations, preview: m.guard_preview },
  protection: {
    protected: m.protection_protected,
    unprotected: m.protection_unprotected,
    unavailable_on_plan: m.protection_unavailable_on_plan,
    unknown: m.protection_unknown,
  },
  agent: {
    'claude-code': m.agent_claude_code,
    codex: m.agent_codex,
    opencode: m.agent_opencode,
    none: m.agent_none,
  },
  state: {
    healthy: m.state_healthy,
    active: m.state_active,
    warning: m.state_warning,
    failing: m.state_failing,
    idle: m.state_idle,
  },
  reason: {
    production_down: m.reason_production_down,
    deployment_failed: m.reason_deployment_failed,
    connection_expired: m.reason_connection_expired,
    deployment_in_progress: m.reason_deployment_in_progress,
    recent_activity: m.reason_recent_activity,
    no_recent_activity: m.reason_no_recent_activity,
    nominal: m.reason_nominal,
  },
  link: { up: m.link_up, down: m.link_down, unknown: m.link_unknown, missing: m.link_missing },
  found: { found: m.found_found, missing: m.found_missing, unknown: m.found_unknown },
  deploy: {
    succeeded: m.deploy_succeeded,
    failed: m.deploy_failed,
    building: m.deploy_building,
    cancelled: m.deploy_cancelled,
  },
  env: { production: m.env_production, preview: m.env_preview },
  action: {
    'dev.started': m.action_dev_started,
    'dev.stopped': m.action_dev_stopped,
    'dev.pulled': m.action_dev_pulled,
    'dev.pushed': m.action_dev_pushed,
    'dev.push_refused': m.action_dev_push_refused,
    'dev.preview_shared': m.action_dev_preview_shared,
    'server.network_set': m.action_server_network_set,
    'server.backed_up': m.action_server_backed_up,
    'server.restore_started': m.action_server_restore_started,
    'server.restored': m.action_server_restored,
    'server.restore_failed': m.action_server_restore_failed,
    'project.site_created': m.action_project_site_created,
    'variable.set': m.action_variable_set,
    'variable.removed': m.action_variable_removed,
    'variable.requested': m.action_variable_requested,
    'release.auto_rolled_back': m.action_release_auto_rolled_back,
    'analytics.linked': m.action_analytics_linked,
    'catalog.skill_saved': m.action_catalog_skill_saved,
    'catalog.template_saved': m.action_catalog_template_saved,
    'catalog.sharing_proposed': m.action_catalog_sharing_proposed,
    'catalog.shared': m.action_catalog_shared,
    'catalog.refused': m.action_catalog_refused,
    'catalog.unshared': m.action_catalog_unshared,
    'admin.catalog_imported': m.action_admin_catalog_imported,
    'manifest.proposed': m.action_manifest_proposed,
    'manifest.read': m.action_manifest_read,
    'manifest.invalid': m.action_manifest_invalid,
    'skills.proposed': m.action_skills_proposed,
    'organization.created': m.action_organization_created,
    'connection.created': m.action_connection_created,
    'connection.revoked': m.action_connection_revoked,
    'project.imported': m.action_project_imported,
    'project.refreshed': m.action_project_refreshed,
    'server.allocated': m.action_server_allocated,
    'server.slept': m.action_server_slept,
    'server.budget_reached': m.action_server_budget_reached,
    'admin.offer_changed': m.action_admin_offer_changed,
    'admin.setting_changed': m.action_admin_setting_changed,
    'server.woken': m.action_server_woken,
    'server.released': m.action_server_released,
    'project.launched': m.action_project_launched,
    'release.evaluated': m.action_release_evaluated,
    'release.proposed': m.action_release_proposed,
    'release.refused': m.action_release_refused,
    'release.approved': m.action_release_approved,
    'release.auto_merged': m.action_release_auto_merged,
    'release.declined': m.action_release_declined,
    'release.mode_changed': m.action_release_mode_changed,
    'release.protected': m.action_release_protected,
    'release.rolled_back': m.action_release_rolled_back,
    'release.rollback_requested': m.action_release_rollback_requested,
    'agent.granted': m.action_agent_granted,
    'agent.revoked': m.action_agent_revoked,
    'plan.changed': m.action_plan_changed,
    'admin.server_slept': m.action_admin_server_slept,
    'usage.read': m.action_usage_read,
    'subscription.declared': m.action_subscription_declared,
    'subscription.ended': m.action_subscription_ended,
  },
  channel: { console: m.channel_console, mcp: m.channel_mcp, system: m.channel_system },
  kind: {
    analytics: m.connections_kind_analytics,
    code_host: m.connections_kind_code_host,
    hosting: m.connections_kind_hosting,
    database: m.connections_kind_database,
    ai: m.connections_kind_ai,
  },
  field: {
    token: m.field_token,
    accountId: m.field_accountId,
    apiKey: m.field_apiKey,
    url: m.field_url,
    username: m.field_username,
    password: m.field_password,
    host: m.field_host,
  },
  source: {
    measured: m.source_measured,
    estimated: m.source_estimated,
    declared: m.source_declared,
    unavailable: m.source_unavailable,
  },
  unavailableReason: { permission: m.reason_permission, no_answer: m.reason_no_answer },
  meter: {
    'hosting.bandwidth': m.meter_hosting_bandwidth,
    'hosting.requests': m.meter_hosting_requests,
    'database.storage': m.meter_database_storage,
    'database.compute': m.meter_database_compute,
    'database.transfer': m.meter_database_transfer,
    'code.actions_minutes': m.meter_code_actions_minutes,
    'ai.cost_30d': m.meter_ai_cost_30d,
    'servers.compute': m.meter_servers_compute,
    account: m.meter_account,
  },
  templateNeed: {
    hosting: m.tneed_hosting,
    database: m.tneed_database,
    analytics: m.tneed_analytics,
    payments: m.tneed_payments,
    emails: m.tneed_emails,
  },
  error: {
    'provider.permission': m.error_provider_permission,
    'provider.not_found': m.error_provider_not_found,
    'provider.conflict': m.error_provider_conflict,
    'provider.rate_limited': m.error_provider_rate_limited,
    'provider.unavailable': m.error_provider_unavailable,
    'provider.unreachable': m.error_provider_unreachable,
    'release.conflict': m.error_release_conflict,
    'release.diverged': m.error_release_diverged,
    'release.merge_failed': m.error_release_merge_failed,
    'release.no_previous': m.error_release_no_previous,
    'release.no_hosting': m.error_release_no_hosting,
    'dev.no_server': m.error_dev_no_server,
    'dev.server_asleep': m.error_dev_server_asleep,
    'dev.unknown': m.error_dev_unknown,
    'dev.clone_failed': m.error_dev_clone_failed,
    'dev.pull_failed': m.error_dev_pull_failed,
    'dev.push_failed': m.error_dev_push_failed,
    'dev.no_preview': m.error_dev_no_preview,
    'server.backup_too_soon': m.error_server_backup_too_soon,
    'server.cold': m.error_server_cold,
    'server.restoring': m.error_server_restoring,
    'server.no_backup': m.error_server_no_backup,
    'code_host.permission_missing': m.error_code_host_permission_missing,
    'hosting.name_taken': m.error_hosting_name_taken,
    'variables.person_only': m.error_variables_person_only,
    'variable.invalid_name': m.error_variable_invalid_name,
    'oauth.unknown_client': m.error_oauth_unknown_client,
    'rate.limited': m.error_rate_limited,
    'analytics.not_connected': m.error_analytics_not_connected,
    'analytics.site_not_found': m.error_analytics_site_not_found,
    'catalog.safety_reserved': m.error_catalog_safety_reserved,
    'catalog.name_taken': m.error_catalog_name_taken,
    'catalog.unreadable': m.error_catalog_unreadable,
    'catalog.not_found': m.error_catalog_not_found,
    'skill.not_found': m.error_skill_not_found,
    'connection.rejected': m.error_connection_rejected,
    'connection.unreachable': m.error_connection_unreachable,
    'connection.exists': m.error_connection_exists,
    'connection.code_host_missing': m.error_connection_code_host_missing,
    'project.already_imported': m.error_project_already_imported,
    'servers.limit_reached': m.error_servers_limit_reached,
    'servers.budget_reached': m.error_servers_budget_reached,
    'plan.not_for_sale': m.error_plan_not_for_sale,
    'plan.phone_needed': m.error_plan_phone_needed,
    'plan.email_needed': m.error_plan_email_needed,
    'licence.not_configured': m.error_licence_not_configured,
    'licence.unknown': m.error_licence_unknown,
    'licence.store_refused': m.error_licence_store_refused,
    'licence.other_product': m.error_licence_other_product,
    'licence.used': m.error_licence_used,
    'licence.inactive': m.error_licence_inactive,
    'admin.setting_refused': m.error_admin_setting_refused,
    'hosting.repository_access': m.error_hosting_repository_access,
    'launch.name_taken': m.error_launch_name_taken,
    'release.changed': m.error_release_changed,
    'release.person_only': m.error_release_person_only,
    'servers.unavailable': m.error_servers_unavailable,
    'admin.forbidden': m.error_admin_forbidden,
  },
};

export function label(table: keyof typeof tables | string, code: string): string {
  const message = tables[table]?.[code];
  if (message) return message();
  return table === 'error' ? m.error_generic({ code }) : code;
}

/** A date in the person's language; « jamais » when there is none. */
export function when(iso: string | null | undefined): string {
  if (!iso) return m.never();
  return new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

/** « il y a 3 h », « 3 hours ago ». */
export function ago(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return m.never();
  const seconds = (new Date(iso).getTime() - now.getTime()) / 1000;
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(Math.round(seconds), 'second');
}

/** Micro-dollars as money in the person's language. */
export function money(micros: number): string {
  return new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'USD' }).format(
    micros / 1_000_000,
  );
}

/** A number in the person's language. */
export function figure(value: number): string {
  return new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }).format(value);
}
