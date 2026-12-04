/**
 * Host half of the plugin-reload plugin.
 *
 * One job: apply plugin code and profile configuration that changed on disk to
 * the *running* Harness, so developing a plugin no longer costs a restart and no
 * longer interrupts work in flight. The running profile already carries the HMR
 * service (`ctx.hmr`), which owns module replacement, the replacement queue, and
 * the profile recomposition. This plugin only adds the two missing entry points:
 * one exact Fetch route the page's button calls, and one agent tool.
 *
 * Both go through `reloadProfile()`, so the button and the tool cannot disagree
 * about what a reload does.
 *
 * Notes that matter for this file:
 * - `reconcileProfile()` must run inside `runExclusive()`; the service states the
 *   requirement, and an unqueued recomposition would race HMR's own watchers.
 * - A replacement that fails to import no longer runs. That throw is reported,
 *   never swallowed: the user has to fix the file and click again.
 * - After this plugin itself is replaced by a reload, the previous generation's
 *   route can still own its path, so the route is patched in place instead of
 *   being registered a second time (a duplicate throws).
 */

import { statSync } from 'node:fs'

/** Exact Fetch route the page's button posts to. */
const RELOAD_PATH = '/api/dsh-plugins-reload/reload'

/**
 * Render one JSON response.
 * @param value - the payload.
 * @param status - HTTP status.
 * @returns the response.
 */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * Describe a thrown value without losing an error code the caller may show.
 * @param error - the thrown value.
 * @returns a one-paragraph description.
 */
function describeError(error) {
  if (error instanceof Error) {
    const code = typeof error.code === 'string' ? `${error.code}: ` : ''
    return `${code}${error.message || error.name}`
  }
  return String(error)
}

/**
 * Whether the request came from this machine, so a remote Peer cannot trigger a
 * reload of the Host it does not own.
 * @param request - the incoming request.
 * @returns true for a loopback Host header.
 */
function isLocal(request) {
  const host = request.headers.get('host') ?? ''
  const name = host.replace(/:\d+$/u, '').replace(/^\[|\]$/gu, '').toLowerCase()
  return name === '127.0.0.1' || name === 'localhost' || name === '::1'
}

/**
 * Read a service without letting an unavailable key throw.
 * @param ctx - the plugin context.
 * @param key - the service key.
 * @returns the service, or undefined.
 */
function service(ctx, key) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(key) : undefined
  } catch {
    return undefined
  }
}

/**
 * Record what each Loader entry is running, so a reload can name the entries it
 * restarted.
 *
 * The fiber is compared rather than the entry: a replaced plugin stops its entry
 * and starts it again, and the entry object itself survives that. Best effort —
 * the Loader is not a catalogued service, so an unavailable or unexpected shape
 * yields no snapshot rather than failing the reload.
 * @param ctx - the plugin context.
 * @returns entry id to running instance, or null when unavailable.
 */
function pluginSnapshot(ctx) {
  try {
    const loader = service(ctx, 'loader')
    const enumerate = loader?.entries
    if (typeof enumerate !== 'function') return null
    const snapshot = new Map()
    for (const entry of enumerate.call(loader)) {
      const id = typeof entry?.id === 'string' ? entry.id : undefined
      if (id === undefined) continue
      snapshot.set(id, entry.fiber ?? entry.ctx ?? entry)
    }
    return snapshot.size > 0 ? snapshot : null
  } catch {
    return null
  }
}

/**
 * Name the entries whose plugin instance differs between two snapshots.
 * @param before - the pre-reload snapshot.
 * @param after - the post-reload snapshot.
 * @returns the changed entry ids, or null when either snapshot is unavailable.
 */
function changedEntries(before, after) {
  if (before === null || after === null) return null
  const changed = []
  for (const [id, plugin] of after) {
    if (before.has(id) && before.get(id) !== plugin) changed.push(id)
  }
  return changed
}

/**
 * Whether a reload may detach preset rows to reach code DSH cannot replace.
 * Enabled: the detach path is narrowed to `@deepseek-ai/dsh-agent-preset` rows
 * and profile structure rows are never touched.
 */
const DEEP_RELOAD_ENABLED = true

/**
 * Package names the Loader mounts, which is what the Client graph is keyed on.
 * @param ctx - the plugin context.
 * @returns the names, or an empty list when the Loader is unavailable.
 */
function mountedPackages(ctx) {
  const names = new Set()
  try {
    const loader = service(ctx, 'loader')
    if (typeof loader?.entries !== 'function') return []
    for (const entry of loader.entries()) {
      const name = entry?.options?.name
      if (typeof name !== 'string' || name === '' || name.includes(':')) continue
      if (name.startsWith('.') || name.startsWith('/')) continue
      names.add(name)
    }
  } catch {
    return []
  }
  return [...names]
}

/**
 * Publish the current Client generation of every mounted package.
 *
 * A Client bundle is served by revision and built once per revision, so loading
 * the page again keeps handing back the bytes the Host already had. `rebuilt()`
 * is what moves that revision, and with unchanged bytes it preserves the graph —
 * so this needs no baseline from the page, only one stat per package.
 * @param ctx - the plugin context.
 * @returns the packages whose Client file moved, and whether publishing is unavailable.
 */
function publishClientBundles(ctx) {
  const clientModules = service(ctx, 'clientModules')
  if (clientModules === undefined || typeof clientModules.rebuilt !== 'function') {
    return { pushed: [], unavailable: true }
  }
  const pushed = []
  for (const name of mountedPackages(ctx)) {
    let moved = false
    try {
      const baseline = typeof clientModules.artifactBaseline === 'function'
        ? clientModules.artifactBaseline(name)
        : undefined
      if (baseline !== undefined && typeof baseline?.path === 'string') {
        const stat = statSync(baseline.path)
        moved = stat.mtimeMs !== baseline.mtimeMs
          || stat.ctimeMs !== baseline.ctimeMs
          || stat.size !== baseline.size
      }
    } catch {
      moved = false
    }
    let rev
    try {
      rev = clientModules.rebuilt(name)
    } catch {
      rev = undefined
    }
    if (moved && typeof rev === 'string') pushed.push(name)
  }
  return { pushed: pushed.sort(), unavailable: false }
}

/** Process-level ledger of preset rows this plugin detached and has not restored. */
const RECOVERY = Symbol.for('dsh-plugins-reload.detached-rows')

/**
 * Record the rows a deep reload is about to detach.
 *
 * The ledger lives on the process, not in this plugin's context: the reload that
 * detaches them replaces this plugin's own entry too, so the generation that
 * finishes the job may not be the one that started it.
 * @param ids - Loader entry ids of the rows being detached.
 */
function rememberDetached(ids) {
  try {
    globalThis[RECOVERY] = ids
  } catch {
    // A frozen global only costs the recovery net, never the reload itself.
  }
}

/** Forget the ledger once every detached row is back. */
function forgetDetached() {
  try {
    delete globalThis[RECOVERY]
  } catch {
    // See rememberDetached.
  }
}

/**
 * Read rows a previous generation detached and did not restore.
 * @returns the Loader entry ids, if any.
 */
function readDetached() {
  try {
    const value = globalThis[RECOVERY]
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : []
  } catch {
    return []
  }
}

/**
 * Attach again any preset row an interrupted deep reload left disabled, so a
 * replaced generation cannot strand live sessions without their preset tools.
 * @param ctx - the plugin context.
 */
async function recoverDetached(ctx) {
  const ids = readDetached()
  if (ids.length === 0) return
  const loader = service(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') return
  const byId = new Map()
  for (const entry of loader.entries()) {
    if (typeof entry?.id === 'string') byId.set(entry.id, entry)
  }
  for (const id of ids) {
    const entry = byId.get(id)
    if (entry === undefined) continue
    try {
      await entry.update({ disabled: false }, false, true)
      ctx.logger?.warn?.(`dsh-plugins-reload: re-attached preset row ${id} after an interrupted reload`)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-plugins-reload: recovering preset row ${id} failed: ${describeError(error)}`)
    }
  }
  forgetDetached()
}

/**
 * Which of these preset ids the registry actually publishes, and whether the
 * default one is among the missing. A pending preset is not registered, so a new
 * session cannot select it; asking the roster keeps that claim evidence-based.
 * @param ctx - the plugin context.
 * @param ids - preset ids to check.
 * @returns missing ids and the default preset id, or null when the roster is unavailable.
 */
async function presetRoster(ctx, ids) {
  const registry = service(ctx, 'agentPresets')
  if (registry === undefined || typeof registry.list !== 'function') return null
  let roster
  try {
    roster = await registry.list()
  } catch {
    return null
  }
  const published = new Set()
  let fallback = null
  for (const preset of Array.isArray(roster) ? roster : []) {
    const id = preset?.id
    if (typeof id === 'string' && id !== '') {
      published.add(id)
      if (preset?.isDefault === true) fallback = id
    }
  }
  if (published.size === 0) return null
  if (fallback === null && typeof registry.resolve === 'function') {
    try {
      const resolved = await registry.resolve()
      if (typeof resolved?.id === 'string') fallback = resolved.id
    } catch {
      fallback = null
    }
  }
  return { missing: ids.filter(id => !published.has(id)), defaultId: fallback }
}

/**
 * The component an entry id belongs to: wrapper segments such as `include` are
 * composition plumbing, so the first segment below them names the real owner.
 * @param id - the Loader entry id.
 * @returns the owner segment, or the id itself when nothing wraps it.
 */
function componentOf(id) {
  const parts = String(id).split(':')
  while (parts.length > 1 && (parts[0] === 'include' || parts[0] === 'group' || parts[0] === 'cordis')) parts.shift()
  return parts.length > 1 ? parts[0] : parts.join(':')
}

/**
 * Services an entry cannot resolve yet: its fiber is pending because an injected
 * service has no provider. Derived from Loader state, not from a message.
 * @param entry - the Loader entry.
 * @returns the service names it waits for.
 */
function waitingFor(entry) {
  const fiber = entry?.fiber
  if (fiber === undefined || fiber === null) return []
  if (fiber.state !== 0 && fiber.state !== 'PENDING') return []
  const inject = fiber.inject
  if (inject === undefined || inject === null) return []
  const missing = []
  for (const name of Object.keys(inject)) {
    let impl
    try {
      impl = fiber.ctx?.get?.(name)
    } catch {
      impl = undefined
    }
    if (impl === undefined) missing.push(name)
  }
  return missing
}

/** Whether a composed row is still waiting for something (FiberState.PENDING). */
function isPendingRow(state) {
  return state === 0 || state === 'PENDING' || state === 'pending'
}

/**
 * Presets whose composed rows are still waiting, typically for a service a
 * removed package used to provide. A retained revision keeps those rows alive,
 * so the sessions bound to it must be rebound to the current composition.
 * @param ctx - the plugin context.
 * @returns the stalled preset ids, how many sessions were rebound, and failures.
 */
async function rebindStalledPresets(ctx, warnings) {
  const registry = service(ctx, 'agentPresets')
  if (registry === undefined) return null
  const loader = service(ctx, 'loader')

  const stalled = new Set()
  const probe = { fromInventory: [], fromWarnings: [], agentPresets: [], agents: 0 }

  // Declared compositions that already show a waiting row.
  if (typeof registry.compositionInventory === 'function') {
    try {
      const inventory = await registry.compositionInventory()
      for (const preset of Array.isArray(inventory) ? inventory : []) {
        const rows = Array.isArray(preset?.rows) ? preset.rows : []
        if (!rows.some(row => isPendingRow(row?.fiberState))) continue
        const id = preset?.id
        if (typeof id === 'string' && id !== '') { stalled.add(id); probe.fromInventory.push(id) }
      }
    } catch (error) {
      ctx.logger?.warn?.(`dsh-plugins-reload: reading preset compositions failed: ${describeError(error)}`)
    }
  }

  // Rows kept alive by a retained revision do not appear above; reconciliation
  // names them by entry id, so read the preset id from that row's config.
  const byId = new Map()
  if (loader !== undefined && typeof loader.entries === 'function') {
    for (const entry of loader.entries()) {
      if (typeof entry?.id === 'string') byId.set(entry.id, entry)
    }
  }
  for (const line of Array.isArray(warnings) ? warnings : []) {
    const match = /^([^\s]+) \(@deepseek-ai\/dsh-agent-preset\)/.exec(String(line))
    if (match === null) continue
    const entryId = match[1]
    const configured = byId.get(entryId)?.options?.config?.id
    const id = typeof configured === 'string' && configured !== ''
      ? configured
      : entryId.startsWith('preset-') ? entryId.slice('preset-'.length) : entryId
    stalled.add(id)
    probe.fromWarnings.push(id)
  }

  if (stalled.size === 0) return { presets: [], rebound: 0, failed: [], probe }

  const agents = service(ctx, 'agents')
  const list = typeof agents?.list === 'function' ? agents.list() : []
  probe.agents = Array.isArray(list) ? list.length : 0
  let rebound = 0
  const failed = []
  for (const agent of Array.isArray(list) ? list : []) {
    let id
    try {
      id = typeof registry.presetForSession === 'function' ? registry.presetForSession(agent?.session) : undefined
    } catch {
      id = undefined
    }
    if (typeof id === 'string' && probe.agentPresets.length < 12 && !probe.agentPresets.includes(id)) probe.agentPresets.push(id)
    if (typeof id !== 'string' || !stalled.has(id)) continue
    try {
      await registry.recompose(agent.ctx, id)
      rebound += 1
    } catch (error) {
      failed.push(`${id}: ${describeError(error)}`)
    }
  }
  return { presets: [...stalled], rebound, failed, probe }
}

/**
 * Apply changed plugin code and profile configuration to the running Harness.
 *
 * Never throws: every outcome becomes a result the caller can render, because a
 * thrown reload would reach the page as an opaque network failure.
 * @param ctx - the plugin context.
 * @returns the outcome, with the reconciliation's warnings, pending modules, and
 *   restart reason when HMR applied the change.
 */
async function reloadProfile(ctx) {
  const hmr = service(ctx, 'hmr')
  if (hmr === undefined || hmr === null) {
    return {
      ok: false,
      code: 'no-hmr',
      message: 'Plugin reload is not running in this profile, so plugin changes apply on restart.',
    }
  }
  if (typeof hmr.reconcileProfile !== 'function') {
    return {
      ok: false,
      code: 'no-hmr',
      message: 'This Harness build exposes no profile reconciliation, so plugin changes apply on restart.',
    }
  }

  const before = pluginSnapshot(ctx)
  const started = Date.now()
  const reconcile = () => hmr.reconcileProfile()
  let result
  let deep = false
  let deepNote = null
  try {
    result = typeof hmr.runExclusive === 'function'
      ? await hmr.runExclusive(reconcile)
      : await reconcile()

    // A preset row owns its own Loader subtree, so HMR reports plugins mounted
    // there as `unmanaged-plugin` and refuses to evict their module. One click
    // still applies them: detach the preset rows, reconcile again while no
    // instance of the changed module runs, then let the rows reload from disk.
    // Nothing here restarts the process.
    const blocked = Array.isArray(result?.pending)
      ? result.pending.filter(item => item?.reason === 'unmanaged-plugin')
      : []
    if (DEEP_RELOAD_ENABLED && blocked.length > 0) {
      deep = true
      const pass = await deepReconcile(ctx, hmr, blocked)
      if (pass.ok === true) {
        result = pass.result
        if (Array.isArray(pass.lost) && pass.lost.length > 0) {
          deepNote = `Preset rows that did not come back: ${pass.lost.join(', ')}.`
        }
        // Settle the new baseline so the next reload compares against these files.
        try {
          result = typeof hmr.runExclusive === 'function'
            ? await hmr.runExclusive(reconcile)
            : await reconcile()
        } catch (error) {
          ctx.logger?.warn?.(`dsh-plugins-reload: settling after a deep reload failed: ${describeError(error)}`)
        }
      } else {
        deepNote = pass.message
      }
    }

    // A preset that a session still holds can keep rows whose provider is gone,
    // and reconciliation reports them as waiting for a service forever. Rebind
    // those sessions to the current composition instead of asking for a restart.
  } catch (error) {
    ctx.logger?.warn?.(`dsh-plugins-reload: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    return { ok: false, code: 'reload-failed', message: describeError(error) }
  }

  // Report what DSH said, word for word, plus one fact read from the Loader: is
  // any entry still waiting for a service? A pending entry never becomes ready on
  // its own, so DSH documents a restart as the remedy.
  const warnings = Array.isArray(result?.warnings) ? result.warnings.map(String) : []
  let needsRestart = false
  try {
    const loaderNow = service(ctx, 'loader')
    if (loaderNow !== undefined && typeof loaderNow.entries === 'function') {
      for (const entry of loaderNow.entries()) {
        if (waitingFor(entry).length > 0) { needsRestart = true; break }
      }
    }
  } catch {
    needsRestart = false
  }

  const pending = Array.isArray(result?.pending)
    ? result.pending.map(item => ({ url: String(item?.url ?? ''), reason: String(item?.reason ?? '') }))
    : []
  // A deep pass can still leave a module pending when a live session retains the
  // preset revision that runs it. Say which sessions hold it, so the reason is
  // actionable instead of a bare "restart required".
  if (deep === true && deepNote === null && pending.length > 0) {
    const holders = presetHolders(ctx, pending)
    if (holders.length > 0) {
      const parts = holders.map(item => `${item.count} session(s) on preset "${item.id}"`)
      deepNote = `Still live because ${parts.join(', ')} retain the revision running it. `
        + 'End those sessions and reload, or restart DSH.'
    }
  }

  // Publishing after reconciliation, not before: a restarted entry publishes its
  // own generation, and this covers the bundles whose files moved without one.
  const { pushed, unavailable } = publishClientBundles(ctx)

  const after = pluginSnapshot(ctx)
  return {
    ok: true,
    ms: Date.now() - started,
    reloaded: changedEntries(before, after),
    tracked: after === null ? null : after.size,
    deep,
    deepNote,
    warnings,
    needsRestart,
    // A published revision reaches the page through the client-hmr event stream,
    // which reloads that one Client module. `unavailable` means this build exposes
    // no bundle service at all, so nothing can be published from here.
    clientPushed: pushed,
    clientPublishUnavailable: unavailable,
    pending,
    restartReason: typeof result?.restartReason === 'string' ? result.restartReason : null,
  }
}

/**
 * Whether a declared preset row names the module a pending URL points at.
 * Both sides lose any `?rev=` the reload itself added, so a row rewritten to a
 * revisioned URL still matches the file it runs.
 * @param declared - the row's `name`, a package name or a URL.
 * @param url - the pending module URL.
 * @returns true when they name the same file.
 */
function namesModule(declared, url) {
  // A Windows path is case-insensitive on disk but a string comparison is not,
  // and a specifier may arrive with backslashes while the URL uses slashes.
  // Fold both forms there; elsewhere the strings are compared as they arrive,
  // where a backslash is a legal filename character and must not be rewritten.
  const fold = (value) => {
    const text = String(value).split('?')[0]
    const onWindows = typeof process !== 'undefined' && process.platform === 'win32'
    return onWindows ? text.replace(/\\/g, '/').toLowerCase() : text
  }
  const file = fold(url)
  const name = fold(declared)
  if (name === '' || file === '') return false
  return file === name || file.includes(name)
}

/**
 * Name the live sessions whose retained preset revision still runs one of the
 * blocked modules. A retained revision keeps its rows alive, so reconciliation
 * cannot evict them; only ending those sessions (or a restart) frees the module.
 * @param ctx - the plugin context.
 * @param pending - modules the reconciliation left pending.
 * @returns preset ids that still hold such a module, with their session count.
 */
function presetHolders(ctx, pending) {
  const loader = service(ctx, 'loader')
  const registry = service(ctx, 'agentPresets')
  const agents = service(ctx, 'agents')
  if (loader === undefined || registry === undefined || agents === undefined) return []
  if (typeof loader.entries !== 'function') return []
  if (typeof registry.presetForSession !== 'function') return []
  if (typeof agents.list !== 'function') return []

  const presetIds = new Set()
  for (const entry of loader.entries()) {
    const name = entry?.options?.name
    if (typeof name !== 'string' || !name.includes('dsh-agent-preset')) continue
    const config = entry?.options?.config
    const rows = config?.plugins
    if (!Array.isArray(rows)) continue
    const touches = rows.some(row => (
      typeof row?.name === 'string' && row.name !== ''
      && pending.some(item => namesModule(row.name, item.url))
    ))
    if (!touches) continue
    if (typeof config?.id === 'string') presetIds.add(config.id)
  }
  if (presetIds.size === 0) return []

  let list = []
  try {
    list = agents.list()
  } catch {
    return []
  }
  const counts = new Map()
  for (const agent of list) {
    let id
    try {
      id = registry.presetForSession(agent?.session)
    } catch {
      id = undefined
    }
    if (typeof id !== 'string' || !presetIds.has(id)) continue
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return [...counts].map(([id, count]) => ({ id, count }))
}

/**
 * Detach every row that owns a Loader subtree (a preset), reconcile while those
 * subtrees are down, then attach the rows again so they import the files on disk.
 *
 * Rows are always attached again, including when reconciliation throws: leaving
 * them disabled would strip live sessions of the tools their preset provides.
 * @param ctx - the plugin context.
 * @param hmr - the HMR service.
 * @returns the reconciliation after the round trip, plus rows that did not return.
 */
async function deepReconcile(ctx, hmr, blocked) {
  const loader = service(ctx, 'loader')
  if (loader === undefined || typeof loader.entries !== 'function') {
    return { ok: false, message: 'This build does not expose the Loader, so preset-mounted code cannot be replaced.' }
  }

  const owners = []
  // Target by the composition a preset row declares: the rows it mounts name the
  // modules it will import, which is exactly what the pending URLs point at.
  for (const entry of loader.entries()) {
    const name = entry?.options?.name
    if (typeof name !== 'string' || !name.includes('dsh-agent-preset')) continue
    const rows = entry?.options?.config?.plugins
    if (!Array.isArray(rows)) continue
    const touches = rows.some(row => (
      typeof row?.name === 'string'
      && row.name !== ''
      && blocked.some(item => namesModule(row.name, item.url))
    ))
    if (touches) owners.push(entry)
  }
  if (owners.length === 0) {
    return { ok: false, message: 'No preset subtree is mounted, so there is nothing to detach.' }
  }

  const detached = []
  for (const owner of owners) {
    try {
      await owner.update({ disabled: true }, false, true)
      detached.push(owner)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-plugins-reload: detaching a preset row failed: ${describeError(error)}`)
    }
  }
  if (detached.length === 0) {
    return { ok: false, message: 'No preset row could be detached, so preset-mounted code still needs a restart.' }
  }

  // Let the detached trees finish disposing before reconciliation compares,
  // or their instances are still running and the module cannot be evicted.
  try {
    if (typeof loader.await === 'function') await loader.await()
  } catch {
    // A tree without pending tasks has nothing to wait for.
  }

  // Written before anything is awaited: the reconciliation below replaces this
  // plugin's own entry, so a generation that dies here must still be recoverable.
  rememberDetached(detached.map(owner => String(owner?.id ?? owner?.options?.id ?? '')))

  let result
  let failure
  try {
    const reconcile = () => hmr.reconcileProfile()
    result = typeof hmr.runExclusive === 'function' ? await hmr.runExclusive(reconcile) : await reconcile()
  } catch (error) {
    failure = error
  }

  const lost = []
  const renamed = []
  try {
    for (const owner of detached) {
      // A retained mount re-imports the same specifier, which resolves to the
      // cached module. Point the changed rows at a revisioned URL instead: Node
      // keys its module cache by URL, so this is the cache clear a preset mount
      // can actually use.
      try {
        const rows = owner?.options?.config?.plugins
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (typeof row?.name !== 'string' || row.name === '') continue
            const hit = blocked.find(item => namesModule(row.name, item.url))
            if (hit === undefined) continue
            renamed.push({ row, name: row.name })
            row.name = `${hit.url}${hit.url.includes('?') ? '&' : '?'}rev=${Date.now()}`
          }
        }
      } catch (error) {
        ctx.logger?.warn?.(`dsh-plugins-reload: rewriting a preset row failed: ${describeError(error)}`)
      }
      try {
        await owner.update({ disabled: false }, false, true)
      } catch (error) {
        lost.push(String(owner?.options?.id ?? owner?.id))
        ctx.logger?.warn?.(`dsh-plugins-reload: re-attaching a preset row failed: ${describeError(error)}`)
      }
    }
    // A rejected revisioned specifier must not leave the preset unusable.
    for (const entry of renamed) {
      if (lost.length === 0) break
      entry.row.name = entry.name
    }
    if (lost.length > 0) {
      for (const owner of detached) {
        try {
          await owner.update({ disabled: true }, false, true)
          await owner.update({ disabled: false }, false, true)
        } catch {
          // The ledger below still names the row for the next generation.
        }
      }
    }
  } finally {
    if (lost.length === 0) forgetDetached()
  }

  // A live session keeps its own mount of the revision it joined, so detaching
  // the row is not enough: rebind those agents to the revision that now imports
  // the revisioned URL. They keep running; only the preset they run is replaced.
  const remounted = []
  const refused = []
  try {
    const registry = service(ctx, 'agentPresets')
    const agents = service(ctx, 'agents')
    if (lost.length === 0 && registry !== undefined && agents !== undefined) {
      const ids = new Set()
      for (const owner of detached) {
        const id = owner?.options?.config?.id
        if (typeof id === 'string') ids.add(id)
      }
      for (const agent of typeof agents.list === 'function' ? agents.list() : []) {
        let id
        try {
          id = registry.presetForSession?.(agent?.session)
        } catch {
          id = undefined
        }
        if (typeof id !== 'string' || !ids.has(id)) continue
        try {
          await registry.recompose(agent.ctx, id)
          remounted.push(String(agent?.session?.id ?? agent?.id ?? id))
        } catch (error) {
          refused.push(`${String(agent?.session?.id ?? agent?.id ?? id)}: ${describeError(error)}`)
        }
      }
    }
  } catch (error) {
    ctx.logger?.warn?.(`dsh-plugins-reload: rebinding live sessions failed: ${describeError(error)}`)
  }

  if (failure !== undefined) return { ok: false, message: describeError(failure) }
  if (remounted.length > 0) {
    ctx.logger?.warn?.(`dsh-plugins-reload: rebound ${remounted.length} live session(s) to the current preset revision`)
  }
  if (refused.length > 0) {
    ctx.logger?.warn?.(`dsh-plugins-reload: sessions that refused the rebind: ${refused.join('; ')}`)
  }
  return { ok: true, result, lost, remounted, refused }
}

/**
 * Render one reload outcome as the text an agent reads back.
 * @param result - the outcome from {@link reloadProfile}.
 * @returns the tool result text.
 */
function summarize(result) {
  if (result.ok !== true) {
    return [
      `Plugin reload did not apply: ${result.message}`,
      result.code === 'no-hmr'
        ? 'This profile runs without HMR; restart the Harness to apply plugin changes.'
        : 'The previous code of a plugin that failed to load is no longer running. Fix the reported file, then reload again.',
    ].join('\n')
  }
  const lines = [`Plugin reload applied in ${result.ms} ms${result.deep === true ? ' (including preset-mounted plugins)' : ''}.`]
  if (result.reloaded !== null) {
    const tracked = typeof result.tracked === 'number' ? ` (${result.tracked} entries tracked)` : ''
    lines.push(result.reloaded.length === 0
      ? `No plugin entry was observed to restart${tracked}.`
      : `Replaced plugin entries: ${result.reloaded.join(', ')}.`)
  }
  if (typeof result.deepNote === 'string' && result.deepNote !== '') lines.push(result.deepNote)
  if (result.restartReason !== null) lines.push(`A restart is still required: ${result.restartReason}.`)
  const clientPushed = Array.isArray(result.clientPushed) ? result.clientPushed : []
  if (clientPushed.length > 0) {
    lines.push(`Client-side code republished for ${clientPushed.join(', ')}: the open page swaps it without reloading.`)
  }
  if (result.clientPublishUnavailable === true) {
    lines.push('This build exposes no Client bundle service, so a window reload cannot apply Client changes.')
  }
  if (result.warnings.length > 0) lines.push(`Warnings:\n${result.warnings.map(text => `- ${text}`).join('\n')}`)
  if (result.pending.length > 0) {
    lines.push(`Changed modules that stay pending until a restart:\n${result.pending
      .map(item => `- ${item.url} (${item.reason})`).join('\n')}`)
  }
  return lines.join('\n')
}

/**
 * Claim one exact Fetch route, patching a retired generation's entry for the same
 * path after a hot reload instead of throwing on a duplicate registration.
 * @param scoped - the scope owning this route.
 * @param connection - the connection service.
 * @param path - absolute path below `/api`.
 * @param methods - methods this route owns.
 * @param handler - Fetch-shaped implementation.
 */
function claim(scoped, connection, path, methods, handler) {
  scoped.effect(() => {
    const existing = connection.fetchRoutes?.get?.(path)
    if (existing !== undefined && existing !== null) {
      existing.fetch = handler
      existing.methods = new Set(methods)
      existing.requestBody = 'buffered'
      return
    }
    return connection.fetch.register({
      path,
      methods,
      // Required: an exact route without a body mode makes the HTTP bridge build
      // a body-carrying request and answer an empty 400 instead of reaching us.
      requestBody: 'buffered',
      fetch: handler,
    })
  }, `dsh-plugins-reload: ${path}`)
}

/**
 * Mount the route and the agent tool.
 * @param ctx - the plugin context.
 */
export function apply(ctx) {
  // A deep reload replaces this plugin's own entry. If the generation that
  // detached preset rows died before attaching them again, the ledger it left
  // behind names them, and this generation puts them back.
  ctx.effect(() => {
    const task = Promise.resolve().then(async () => {
      try {
        await recoverDetached(ctx)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-plugins-reload: recovery failed: ${describeError(error)}`)
      }
    })
    return () => { void task }
  }, 'dsh-plugins-reload: preset row recovery')

  // A Host restart or a replace of this plugin leaves the open page on whatever
  // revision the graph was composed with; publishing once on load closes that gap
  // without waiting for someone to press the button. Deferred so boot is not
  // delayed by a stat per mounted package.
  const publishTask = setTimeout(() => {
    try {
      publishClientBundles(ctx)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-plugins-reload: publishing Client bundles failed: ${describeError(error)}`)
    }
  }, 800)
  ctx.effect(() => () => clearTimeout(publishTask), 'dsh-plugins-reload: initial publish')

  ctx.inject(['connection'], (scoped) => {
    const connection = service(scoped, 'connection')
    if (connection === undefined || typeof connection.fetch?.register !== 'function') return
    claim(scoped, connection, RELOAD_PATH, ['POST'], async (request) => {
      if (!isLocal(request)) {
        return json({ ok: false, code: 'not-local', message: 'A reload is available on the local machine only.' }, 403)
      }
      return json(await reloadProfile(ctx))
    })
  })

  ctx.inject(['tools'], (scoped) => {
    const tools = service(scoped, 'tools')
    if (tools === undefined || typeof tools.register !== 'function') return
    scoped.effect(() => tools.register({
      name: 'reload_plugins',
      description: 'Apply plugin code and profile configuration that changed on disk to the running Harness, '
        + 'without restarting it and without interrupting the current session. '
        + 'Use it after editing an installed or linked plugin, or after changing profile configuration, '
        + 'instead of asking the user to restart. It returns what was replaced, any warnings, and whether a '
        + 'restart is still required. A plugin that fails to load is reported and stops running until fixed.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: value }],
      },
      async execute() {
        return summarize(await reloadProfile(ctx))
      },
    }), 'dsh-plugins-reload: agent tool')
  })
}
