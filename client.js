window.__ModuleLoader__.load({
  id: 'dsh-plugins-reload',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Dictionary namespace owned by this plugin. */
    const NS = 'pluginReload';
    /** Exact Fetch route the Host half answers. */
    const API = '/api/dsh-plugins-reload/reload';

    const DICTS = {
      en: {
        'tab.label': 'Plugin reload',
        'panel.subtitle': 'Apply changed plugin code and profile configuration to the running Harness — no restart, no interrupted work.',
        'button.reload': 'Reload now',
        'button.running': 'Reloading…',
        'state.ok': 'Reloaded',
        'state.failed': 'Did not apply',
        'state.partial': 'Reloaded, restart still required',
        'placeholder': 'No reload yet. The result appears here.',
        'row.elapsed': 'Time',
        'row.replaced': 'Reloaded',
        'row.none': 'No plugin was reloaded.',
        'row.unknown': 'Not reported by this build.',
        'row.warnings': 'Warnings',
        'warn.restart': 'A component is not ready. Restart DSH.',
        'state.swapped': 'Client-side code was replaced in place: no page reload needed.',
        'state.refreshed': 'The page reloaded, so the UI is already the new code.',
        'state.needsRestart': 'This build cannot republish Client code; restart DSH.',
        'note.inspectorFetch': 'The experimental inspector’s network panel stays empty: fetch is an accessor here, so it cannot be wrapped safely.',
        'block.line': 'Restart required: {entries} not ready (missing {services}).',
        'row.pendingTitle': 'Part of this needs a restart',
        'reason.unmanaged': 'Part of this plugin is already loaded into a session that is open, for example through an agent preset. DSH cannot swap that part while it runs, so restart DSH to apply it.',
        'reason.host': 'The change touches code of the DSH process itself, which cannot be replaced while DSH runs. Restart DSH.',
        'reason.comparison': 'DSH could not tell which files on disk had changed, so nothing was replaced. Restart DSH.',
        'reason.other': 'DSH reported that this change cannot be applied live. Restart DSH.',
        'error.disconnected': 'This page is no longer connected to the Host that serves it — usually because DSH restarted. Reload the window, then reload plugins again.',
        'hint.summary': 'What a reload applies',
        'hint.body':
          'Reads plugin code and configuration from disk, and swaps it into the running Harness.\n' +
          'Restarts only the plugins whose files actually changed; work already in progress keeps running.\n' +
          'A plugin that fails to load stops running, until you fix its files and reload again.\n' +
          'Changes apply in place. Only a Client bundle the Host cannot republish makes the page reload.',
      },
      zh: {
        'tab.label': '插件重载',
        'panel.subtitle': '把改过的插件代码和配置应用到正在运行的 Harness —— 不重启，不打断进行中的任务。',
        'button.reload': '立即重载',
        'button.running': '重载中…',
        'state.ok': '已重载',
        'state.failed': '未生效',
        'state.partial': '已重载，部分改动需重启',
        'placeholder': '还没有重载记录，结果会显示在这里。',
        'row.elapsed': '耗时',
        'row.replaced': '已重载',
        'row.none': '没有插件被重载。',
        'row.unknown': '当前版本未报告。',
        'row.warnings': '警告',
        'warn.restart': '有组件未就绪，需要重启 DSH。',
        'state.swapped': '浏览器侧的代码已就地替换，页面没有刷新。',
        'state.refreshed': '页面已刷新，界面现在就是新代码。',
        'state.needsRestart': '这个版本发布不了浏览器侧代码，需要重启 DSH。',
        'note.inspectorFetch': '实验性检查器的网络面板会是空的（这里的 fetch 是访问器，无法安全包装）。',
        'block.line': '因 {entries} 组件未就绪（缺 {services}），需要重启 DSH。',
        'row.pendingTitle': '还有一部分要重启才生效',
        'reason.unmanaged': '这个插件有一部分已经加载进打开着的会话里（比如通过 agent preset），DSH 没法在运行中替换它，要重启 DSH 才会生效。',
        'reason.host': '改动涉及 DSH 自身的代码，运行期间替换不了，要重启 DSH。',
        'reason.comparison': 'DSH 看不出磁盘上哪些文件被改过，为了安全什么都没替换，要重启 DSH。',
        'reason.other': 'DSH 说这项改动没法在运行中应用，要重启 DSH。',
        'error.disconnected': '这个页面已经和提供它的宿主断开（通常是 DSH 重启过）。刷新窗口后再点一次重载。',
        'hint.summary': '一次重载会应用什么',
        'hint.body':
          '重新读一遍磁盘上的插件代码和配置，换掉正在运行的那一份。\n' +
          '只重启文件真的改过的插件，其它正在跑的任务照常继续。\n' +
          '加载失败的插件会停下来，改好文件再重载一次就能恢复。\n' +
          '改动就地生效，页面不刷新；只有浏览器侧代码发布不出去时，才会自动刷新一次。',
      },
    };

    const CSS = `
.dsh-pr__page{width:100%;display:flex;flex-direction:column;gap:16px;color:var(--dsw-alias-label-primary);font-family:inherit}
.dsh-pr__toolbar{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dsh-pr__intro{flex:1 1 auto;max-width:640px;margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__btn{flex:none;display:inline-flex;align-items:center;gap:6px;border:none;border-radius:8px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);padding:7px 14px;font-size:13px;font-weight:500;font-family:inherit;line-height:20px;cursor:pointer}
.dsh-pr__btn:hover:not(:disabled){opacity:.9}
.dsh-pr__btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-pr__btn:disabled{opacity:.55;cursor:default}
.dsh-pr__card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:12px;overflow:hidden}
.dsh-pr__head{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsh-pr__dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary)}
.dsh-pr__dot[data-state="ok"]{background:var(--dsw-alias-state-success-primary)}
.dsh-pr__dot[data-state="warn"]{background:var(--dsw-alias-state-warn-primary)}
.dsh-pr__dot[data-state="failed"]{background:var(--dsw-alias-state-error-primary)}
.dsh-pr__dot[data-state="running"]{background:var(--dsw-alias-label-secondary);animation:dsh-pr-pulse 1.2s ease-in-out infinite}
.dsh-pr__label{font-size:13px;line-height:20px;font-weight:500;min-width:0}
.dsh-pr__time{margin-left:auto;flex:none;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsh-pr__body{padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.dsh-pr__kv{display:grid;grid-template-columns:72px minmax(0,1fr);gap:6px 14px;margin:0;font-size:13px;line-height:20px}
.dsh-pr__kv dt{margin:0;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__kv dd{margin:0;min-width:0;word-break:break-word}
.dsh-pr__chips{display:flex;flex-wrap:wrap;gap:6px}
.dsh-pr__chip{display:inline-flex;align-items:center;max-width:100%;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:6px;padding:1px 7px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsh-pr__muted{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px}
.dsh-pr__notes{display:flex;flex-direction:column;gap:2px}
.dsh-pr__note{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__mono{margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:18px}
.dsh-pr__error{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
.dsh-pr__notice{display:flex;flex-direction:column;gap:2px;margin-top:8px;padding:9px 12px;border-left:2px solid var(--dsw-alias-state-warn-primary);border-radius:0 8px 8px 0;background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent)}
.dsh-pr__noticeTitle{margin:0;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-state-warn-label)}
.dsh-pr__noticeLine{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-warn-label)}
.dsh-pr__noticeNote{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-pr__placeholder{margin:0;padding:2px 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__details{margin:0}
.dsh-pr__summary{display:inline-flex;align-items:center;gap:6px;list-style:none;cursor:pointer;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-pr__summary::-webkit-details-marker{display:none}
.dsh-pr__summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:4px}
.dsh-pr__summaryIcon{transition:transform .15s ease}
.dsh-pr__details[open] .dsh-pr__summaryIcon{transform:rotate(90deg)}
.dsh-pr__hintList{display:flex;flex-direction:column;gap:2px;margin:8px 0 0;max-width:640px}
.dsh-pr__hintLine{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsh-pr__spin{animation:dsh-pr-spin .9s linear infinite;transform-origin:50% 50%}
@keyframes dsh-pr-spin{to{transform:rotate(360deg)}}
@keyframes dsh-pr-pulse{0%,100%{opacity:1}50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.dsh-pr__spin,.dsh-pr__dot{animation:none}}
`;

    /** Locale translator, rebound once the Client locale service is available. */
    let translate = (key) => String(DICTS.en[key] ?? key);
    const t = (key) => translate(key);

    /**
     * The one action's state, shared by every surface so they never disagree.
     */
    /** The last report, carried across the reload this button performs. */
    const PERSIST_KEY = 'dsh-plugins-reload:last';
    /** The panel to return to after that reload. */
    const RETURN_KEY = 'dsh-plugins-reload:return';

    /**
     * Read and clear the report the previous reload left for this page.
     * @returns the stored payload, or null.
     */
    function takePersisted() {
      try {
        const raw = sessionStorage.getItem(PERSIST_KEY);
        if (raw === null) return null;
        sessionStorage.removeItem(PERSIST_KEY);
        const parsed = JSON.parse(raw);
        return parsed !== null && typeof parsed === 'object' && parsed.result ? parsed : null;
      } catch {
        return null;
      }
    }

    const carried = takePersisted();

    const store = {
      state: {
        status: carried === null ? 'idle' : 'ok',
        result: carried === null ? null : carried.result,
        error: null,
        at: carried === null ? 0 : carried.at,
        refreshed: carried !== null,
      },
      listeners: new Set(),
      set(patch) {
        store.state = { ...store.state, ...patch };
        for (const listener of [...store.listeners]) listener();
      },
      subscribe(listener) {
        store.listeners.add(listener);
        return () => { store.listeners.delete(listener); };
      },
    };

    /** Read the shared state inside a component. */
    function useStore() {
      const [, bump] = React.useState(0);
      React.useEffect(() => store.subscribe(() => bump((value) => value + 1)), []);
      return store.state;
    }

    /**
     * Ask the Host to apply what changed on disk. One reload at a time: a second
     * click while running is ignored.
     */
    async function reload() {
      if (store.state.status === 'running') return;
      store.set({ status: 'running', error: null });
      try {
        const response = await fetch(API, {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        });
        const payload = await response.json().catch(() => null);
        if (payload === null) {
          store.set({ status: 'failed', result: null, error: `HTTP ${response.status}`, at: Date.now() });
          return;
        }
        if (payload.ok === true) {
          store.set({ status: 'ok', result: payload, error: null, at: Date.now() });
          // Reload the window, which is what Cmd+R does: every bundle is fetched
          // again at its current revision, so Host modules and Client modules end
          // up on the same files. The report and the panel survive the trip.
          try {
            sessionStorage.setItem(PERSIST_KEY, JSON.stringify({ result: payload, at: Date.now() }));
            sessionStorage.setItem(RETURN_KEY, 'plugins');
          } catch {
            // Storage refused: the reload still applies the code, only the report is lost.
          }
          location.reload();
          return;
        }
        store.set({
          status: 'failed',
          result: null,
          error: payload.message || payload.code || 'reload failed',
          at: Date.now(),
        });
      } catch (error) {
        const message = (error && error.message) || String(error);
        // A dead origin after a Host restart surfaces as a network-level failure;
        // say what the person can do instead of repeating the browser wording.
        const disconnected = error instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(message);
        store.set({
          status: 'failed',
          result: null,
          error: disconnected ? t('error.disconnected') : message,
          at: Date.now(),
        });
      }
    }

    /** The reload glyph, drawn once and reused at every size. */
    function Glyph({ size, spinning, className }) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        className: spinning ? 'dsh-pr__spin' : className,
        style: { display: 'block', flex: 'none' },
      },
      h('path', { d: 'M20 12a8 8 0 1 1-2.5-5.8' }),
      h('path', { d: 'M20.4 4.2v4.2h-4.2' }));
    }

    /** The small chevron used by the disclosure. */
    function Chevron() {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: 12,
        height: 12,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        className: 'dsh-pr__summaryIcon',
        style: { display: 'block', flex: 'none' },
      }, h('path', { d: 'M9 6l6 6-6 6' }));
    }

    /** Clock time of the last run, in the 24-hour form the rest of the app uses. */
    function formatTime(at) {
      return new Date(at).toLocaleTimeString(undefined, { hour12: false });
    }

    /** Human explanation of a restart reason DSH reports. */
    function reasonText(reason) {
      if (reason === 'unmanaged-plugin') return t('reason.unmanaged');
      if (reason === 'host-module') return t('reason.host');
      if (reason === 'module-comparison') return t('reason.comparison');
      return t('reason.other');
    }

    /** The toolbar: what this does, and the one action. */
    function Toolbar({ running }) {
      return h('div', { className: 'dsh-pr__toolbar' },
        h('p', { className: 'dsh-pr__intro' }, t('panel.subtitle')),
        h('button', {
          type: 'button',
          className: 'dsh-pr__btn',
          disabled: running,
          onClick: () => { void reload(); },
        }, h(Glyph, { size: 14, spinning: running }), running ? t('button.running') : t('button.reload')));
    }

    /** Before the first reload: one line saying where the result will appear. */
    function Placeholder() {
      return h('p', { className: 'dsh-pr__placeholder' }, t('placeholder'));
    }

    /** The manual, folded away so it never competes with the action. */
    function HintDisclosure() {
      return h('details', { className: 'dsh-pr__details' },
        h('summary', { className: 'dsh-pr__summary' },
          h(Chevron, null),
          t('hint.summary')),
        h('div', { className: 'dsh-pr__hintList' },
          String(t('hint.body')).split('\n').map((line, index) => h('p', { key: index, className: 'dsh-pr__hintLine' }, line))));
    }

    /** What the last reload did, as one block. */
    function ResultCard({ state }) {
      const result = state.result;
      const replaced = result && Array.isArray(result.reloaded) ? result.reloaded : null;
      const warnings = result && Array.isArray(result.warnings) ? result.warnings : [];
      const pending = result && Array.isArray(result.pending) ? result.pending : [];
      const restartReason = result && typeof result.restartReason === 'string' ? result.restartReason : null;
      const failed = state.status === 'failed';
      const running = state.status === 'running';
      const partial = state.status === 'ok' && restartReason !== null;
      const tone = running ? 'running' : failed ? 'failed' : partial ? 'warn' : 'ok';

      const head = h('div', { className: 'dsh-pr__head' },
        h('span', { className: 'dsh-pr__dot', 'data-state': tone }),
        h('span', { className: 'dsh-pr__label' },
          running ? t('button.running') : t(failed ? 'state.failed' : partial ? 'state.partial' : 'state.ok')),
        state.at === 0 ? null : h('time', { className: 'dsh-pr__time' }, formatTime(state.at)));

      const rows = [];
      if (failed) {
        rows.push(h('p', { key: 'error', className: 'dsh-pr__error' }, state.error));
      } else if (result !== null) {
        rows.push(h('dl', { key: 'kv', className: 'dsh-pr__kv' },
          h('dt', null, t('row.elapsed')),
          h('dd', null, `${result.ms} ms`),
          h('dt', null, t('row.replaced')),
          h('dd', null,
            replaced === null
              ? h('span', { className: 'dsh-pr__muted' }, t('row.unknown'))
              : replaced.length === 0
                ? h('span', { className: 'dsh-pr__muted' }, t('row.none'))
                : h('div', { className: 'dsh-pr__chips' },
                  replaced.map((name) => h('span', { key: name, className: 'dsh-pr__chip' }, name)))),
          warnings.length === 0
            ? null
            : h('dt', { key: 'warnLabel' }, t('row.warnings')),
          warnings.length === 0
            ? null
            : h('dd', { key: 'warnValue' },
              h('div', { className: 'dsh-pr__notes' },
                h('ul', { className: 'dsh-pr__list' }, warnings.map((text, index) => h('li', { key: index }, text))),
                state.result?.needsRestart === true
                  ? h('p', { className: 'dsh-pr__note', style: { color: 'var(--dsw-alias-state-warn-label)' } }, t('warn.restart'))
                  : null)),
          ));

        if (state.refreshed === true) {
          rows.push(h('p', { key: 'refreshed', className: 'dsh-pr__muted' }, t('state.refreshed')));
        } else if (result !== null && result.clientWindowReload === true) {
          rows.push(h('p', { key: 'needsRestart', className: 'dsh-pr__muted' }, t('state.needsRestart')));
        } else if (result !== null && Array.isArray(result.clientPushed) && result.clientPushed.length > 0) {
          rows.push(h('p', { key: 'swapped', className: 'dsh-pr__muted' }, t('state.swapped')));
        }
        if (pending.length > 0 || restartReason !== null) {
          rows.push(h('div', { key: 'notice', className: 'dsh-pr__notice' },
            h('p', { className: 'dsh-pr__noticeTitle' }, t('row.pendingTitle')),
            pending.length === 0
              ? null
              : h('p', { className: 'dsh-pr__mono' }, pending.map((item) => item.url).join('\n')),
            restartReason === null
              ? null
              : h('p', { className: 'dsh-pr__noticeNote' }, reasonText(restartReason))));
        }
      }

      return h('section', { className: 'dsh-pr__card' },
        head,
        rows.length === 0 ? null : h('div', { className: 'dsh-pr__body' }, rows));
    }

    /**
     * Build the tab's content from one snapshot. Pure: it calls no hooks, so the
     * component can wrap it and keep a failure on screen instead of rendering
     * nothing.
     * @param state - the shared action state.
     * @returns the tab content.
     */
    function renderBody(state) {
      const running = state.status === 'running';
      return h('div', { className: 'dsh-pr__page' },
        h(Toolbar, { running }),
        state.status === 'idle' ? h(Placeholder, null) : h(ResultCard, { state }),
        h(HintDisclosure, null));
    }

    /** The Plugins page tab: the action, then what it did. */
    function TabPage() {
      // Hooks first and unconditionally, so a failure below cannot change their order.
      const state = useStore();
      try {
        return renderBody(state);
      } catch (error) {
        return h('div', { className: 'dsh-pr__page' },
          h('section', { className: 'dsh-pr__card' },
            h('div', { className: 'dsh-pr__body' },
              h('p', { className: 'dsh-pr__error' }, `dsh-plugins-reload: ${(error && error.message) || String(error)}`))));
      }
    }

    /**
     * Return to the panel this page reloaded from, so the reload does not drop the
     * person into whatever panel the app boots into.
     * @param ctx - the Client plugin context.
     */
    function returnToPanel(ctx) {
      let marker = null;
      try {
        marker = sessionStorage.getItem(RETURN_KEY);
        if (marker !== null) sessionStorage.removeItem(RETURN_KEY);
      } catch {
        return;
      }
      if (marker === null) return;
      let attempts = 0;
      let selected = false;
      /**
       * Select this tab in the page that owns it. The page keeps its selection in
       * memory and exposes no setter, so the tab's own button is pressed by its
       * label — the same action a person would take.
       */
      const focusTab = () => {
        if (typeof document === 'undefined') return false;
        const label = String(t('tab.label'));
        const candidates = document.querySelectorAll('button, [role="tab"], [role="button"]');
        for (const node of candidates) {
          if (typeof node.textContent !== 'string' || node.textContent.trim() !== label) continue;
          try {
            node.click();
            return true;
          } catch {
            return false;
          }
        }
        return false;
      };
      const focus = () => {
        const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined;
        const select = layout && layout.selectPanel;
        if (typeof select === 'function') {
          try {
            select.call(layout, marker);
            selected = true;
          } catch {
            // Not registered yet: retry below.
          }
        }
        if (selected && focusTab()) return;
        attempts += 1;
        if (attempts < 25) setTimeout(focus, 120);
      };
      setTimeout(focus, 120);
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        returnToPanel(ctx);
        ctx.effect(() => ctx.locale.register(NS, 'en', DICTS.en), 'dsh-plugins-reload: en dictionary');
        ctx.effect(() => ctx.locale.register(NS, 'zh', DICTS.zh), 'dsh-plugins-reload: zh dictionary');
        translate = ctx.locale.bind(NS);

        ctx.effect(() => {
          if (typeof document === 'undefined') return undefined;
          const tag = document.createElement('style');
          tag.dataset.plugin = 'dsh-plugins-reload';
          tag.dataset.pluginCss = 'dsh-plugins-reload';
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => tag.remove();
        }, 'dsh-plugins-reload: styles');

        ctx.slots.inject('plugins.tab', () => ctx.slots.register({
          name: 'plugins.tab',
          id: 'plugins-reload',
          order: 10,
          label: () => t('tab.label'),
          locale: NS,
        }, TabPage));
      },
    };
  },
});
