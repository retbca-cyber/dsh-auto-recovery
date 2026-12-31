/**
 * dsh-auto-recovery settings page.
 *
 * Hand-written client bundle: no build step and no dependency on private UI
 * primitives. Only React and the public `settings.section` slot are used.
 */
window.__ModuleLoader__.load({
  id: 'dsh-auto-recovery',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const PLUGIN = 'dsh-auto-recovery'
    const API = '/dsh-auto-recovery'
    const DEFAULT_PROMPT = [
      '上一条回复因为错误或意外中断而停止了。请从中断处继续完成用户的原始任务，不要从头重做，也不要重复已经确认的内容。',
      '先检查会话中已有结果和中断前工具调用的实际状态：已经成功的不要重复执行，结果不确定的先核实，再继续未完成的部分。',
      '如果无法继续，请明确说明原因和已经完成的内容。',
    ].join('\n\n')

    const TEXT = {
      zh: {
        nav: '自动恢复',
        eyebrow: 'AUTO RECOVERY',
        title: '对话自动恢复',
        subtitle: '回答因错误停止时可自动接回正轨；也可以在下方开启意外中断恢复。',
        on: '自动恢复已开启',
        off: '自动恢复已暂停',
        onHint: '守护已生效，出现异常时会按下方策略自动续跑。',
        offHint: '当前不会触发任何恢复；已有等待队列已清空。',
        enabled: '启用自动恢复',
        loading: '正在读取恢复设置…',
        loadFailed: '无法读取设置',
        retryLoad: '重新加载',
        save: '保存设置',
        saving: '保存中…',
        saved: '设置已保存并立即生效',
        unsaved: '有未保存的修改',
        clean: '所有设置已保存',
        policy: '恢复策略',
        policyHint: '选择哪些异常值得自动续跑。',
        onError: '报错后自动恢复',
        onErrorDesc: '模型请求失败、工具异常或一轮对话以错误结束时，按退避间隔自动继续。',
        onInterrupted: '意外中断后自动恢复',
        onInterruptedDesc: '开启后，宿主重启、进程崩溃、连接断开或 hook 中断时继续未完成的工作。只影响之后的异常，不会续跑已经停止的旧对话。',
        resumeOnUserStop: '手动停止后也恢复',
        resumeOnUserStopDesc: '开启后，即使是你主动点了停止，也会被当成中断自动续跑。',
        skipSubagents: '忽略子代理会话',
        skipSubagentsDesc: '避免自动续跑后台子代理；主对话的恢复不受影响。',
        rhythm: '重试节奏',
        rhythmHint: '第 N 次重试前等待的间隔按指数增长，并受上限约束。',
        maxRetries: '最大自动恢复次数',
        maxRetriesHint: '1 – 10 次；限制同一故障周期的自动重试次数，避免无限重发。',
        baseDelay: '首次等待（毫秒）',
        baseDelayHint: '第一次自动续跑前的等待时间。',
        maxDelay: '最长等待（毫秒）',
        maxDelayHint: '指数退避不会超过这个值，且不能小于首次等待。',
        startupDelay: '启动后等待（毫秒）',
        startupDelayHint: '宿主重启后，留出一点时间让会话恢复再续跑。',
        ms: 'ms',
        promptTitle: '续跑指令',
        promptHint: '恢复时以系统续跑请求发送，不会伪装成你的新消息。',
        promptPlaceholder: '告诉模型如何接着上次的工作继续…',
        resetPrompt: '恢复默认指令',
        chars: '字符',
        pendingTitle: '等待恢复',
        pendingEmpty: '当前没有排队中的恢复任务。',
        pendingReasonError: '错误',
        pendingReasonInterrupted: '中断',
        attemptOf: '下次为第 {n} 次尝试',
        inSeconds: '约 {n} 秒后',
        inFlight: '正在进行，马上触发',
        retryNow: '立即恢复',
        triggering: '发送中…',
        historyTitle: '最近记录',
        historyEmpty: '还没有恢复记录。发生错误或中断后，处理过程会出现在这里。',
        historyHint: '仅保留本机最近 80 条处理记录。',
        showAll: '显示全部',
        showLess: '收起',
        clearLogs: '清空记录',
        resetStats: '重置统计与记录',
        resetConfirm: '确定清空全部统计数据和恢复记录吗？当前等待队列不会触发。',
        clearConfirm: '确定清空最近记录吗？统计数据会保留。',
        cancel: '取消',
        confirm: '确定',
        statsRecovered: '恢复成功',
        statsErrors: '捕获错误',
        statsInterrupted: '捕获中断',
        statsAttempts: '已发续跑',
        statsGaveUp: '停止重试',
        statSinceStart: '本次启动成功 {n} 次',
        refresh: '刷新',
        footer: 'DSH Auto Recovery · v{version}',
        errorUnknown: '操作失败，请稍后重试',
        errorNetwork: '无法连接 DSH，请确认应用仍在运行',
        errorRetryLimit: '最大自动恢复次数需为 1–10 的整数',
        errorDelay: '等待时间需在 250–300000 毫秒之间',
        errorMaxDelay: '最长等待需在 500–900000 毫秒之间，且不小于首次等待',
        errorStartupDelay: '启动后等待需在 250–60000 毫秒之间',
        errorPromptEmpty: '续跑指令不能为空',
        errorPromptLong: '续跑指令不能超过 4000 个字符',
        activeTitle: '正在运行',
        activeCount: '{n} 个对话正在运行，异常时会自动处理。',
        action_scheduled: '已安排恢复',
        action_triggered: '已发送续跑',
        action_recovered: '恢复成功',
        action_gaveUp: '停止重试',
        action_skipped: '跳过恢复',
        action_triggerFailed: '发送失败',
        action_cleared: '已取消',
        historyRecovered: '第 {attempt} 次自动恢复后本轮已完成',
        historyGaveUpMax: '已达到最大自动重试次数（{max}）',
        historyScheduledError: '将在 {seconds} 秒后进行第 {attempt} 次恢复',
        historyScheduledInterrupted: '检测到对话中断，将在 {seconds} 秒后继续',
        historyScheduledStartup: '发现上次运行中断的对话，准备继续',
        historyResolveRetry: '暂时无法打开会话（{detail}），{seconds} 秒后重试（{check}/{limit}）',
        historySkippedMissing: '会话不存在：{detail}',
        historySkippedUnresolvable: '多次尝试后仍无法打开会话：{detail}',
        historySkippedBusy: '会话仍在运行，未重复发送恢复指令',
        historySkippedUnknown: '无法读取会话记录，已放弃本次自动恢复',
        historyTriggerFailedMax: '发送恢复指令失败，且已达到最大重试次数',
        historyTriggeredManual: '已手动触发恢复',
        historyTriggeredAttempt: '第 {attempt} 次自动恢复已发出',
        historySkippedUserStop: '手动停止不自动恢复',
        refreshed: '已刷新',
        retryDeferred: '恢复已排队，稍后会再尝试',
        retryBusy: '该会话的恢复正在进行中',
        gaveUpTitle: '已停止重试',
        gaveUpHint: '以下会话已用完自动重试次数。补充预算或手动恢复后可再次尝试。',
        sep: '：',
        session: '会话',
        active: '运行中',
        noActive: '当前没有运行中的对话。',
        language: 'EN',
        switchLang: 'Switch to English',
      },
      en: {
        nav: 'Auto Recovery',
        eyebrow: 'AUTO RECOVERY',
        title: 'Automatic conversation recovery',
        subtitle: 'Recover answers after errors automatically, and optionally after unexpected interruptions.',
        on: 'Auto recovery is on',
        off: 'Auto recovery is paused',
        onHint: 'The guard is active and will resume conversations using the policy below.',
        offHint: 'Nothing will recover right now; queued recoveries have been cleared.',
        enabled: 'Enable auto recovery',
        loading: 'Reading recovery settings…',
        loadFailed: 'Could not load settings',
        retryLoad: 'Reload',
        save: 'Save settings',
        saving: 'Saving…',
        saved: 'Settings saved and applied',
        unsaved: 'You have unsaved changes',
        clean: 'All settings are saved',
        policy: 'Recovery policy',
        policyHint: 'Choose which failures deserve an automatic continuation.',
        onError: 'Recover after errors',
        onErrorDesc: 'When a model request, tool call, or whole turn ends in an error, continue after a backoff delay.',
        onInterrupted: 'Recover after unexpected interruptions',
        onInterruptedDesc: 'When on, continue unfinished work after a host restart, crash, dropped connection, or hook interruption. Future interruptions only; already stopped chats are not resumed.',
        resumeOnUserStop: 'Also recover after manual stops',
        resumeOnUserStopDesc: 'When on, even clicking Stop counts as an interruption and gets resumed.',
        skipSubagents: 'Ignore subagent sessions',
        skipSubagentsDesc: 'Keep background subagents from being resumed automatically; the main conversation is unaffected.',
        rhythm: 'Retry pacing',
        rhythmHint: 'The wait before retry N grows exponentially and is capped.',
        maxRetries: 'Maximum auto-recovery attempts',
        maxRetriesHint: '1–10 attempts. Caps automatic retries within one failure streak so a transient outage does not become a runaway loop.',
        baseDelay: 'First wait (ms)',
        baseDelayHint: 'How long to wait before the first automatic continuation.',
        maxDelay: 'Maximum wait (ms)',
        maxDelayHint: 'Exponential backoff never exceeds this, and it cannot be lower than the first wait.',
        startupDelay: 'Wait after startup (ms)',
        startupDelayHint: 'After a host restart, give sessions a moment to reopen before continuing.',
        ms: 'ms',
        promptTitle: 'Continuation prompt',
        promptHint: 'Sent as a system continuation request, not disguised as a new message from you.',
        promptPlaceholder: 'Tell the model how to pick up the unfinished work…',
        resetPrompt: 'Reset to default prompt',
        chars: 'characters',
        pendingTitle: 'Waiting to recover',
        pendingEmpty: 'No recoveries are queued right now.',
        pendingReasonError: 'Error',
        pendingReasonInterrupted: 'Interrupted',
        attemptOf: 'Next up: attempt {n}',
        inSeconds: 'in about {n}s',
        inFlight: 'In progress, firing now',
        retryNow: 'Recover now',
        triggering: 'Sending…',
        historyTitle: 'Recent activity',
        historyEmpty: 'No recoveries yet. Errors and interruptions handled by the plugin will show up here.',
        historyHint: 'Only the latest 80 events are kept on this machine.',
        showAll: 'Show all',
        showLess: 'Show less',
        clearLogs: 'Clear log',
        resetStats: 'Reset stats and log',
        resetConfirm: 'Clear all statistics and recovery history? The pending queue will not fire.',
        clearConfirm: 'Clear recent activity? Statistics are kept.',
        cancel: 'Cancel',
        confirm: 'Confirm',
        statsRecovered: 'Recovered',
        statsErrors: 'Errors caught',
        statsInterrupted: 'Interruptions caught',
        statsAttempts: 'Continuations sent',
        statsGaveUp: 'Gave up',
        statSinceStart: '{n} successful recoveries this run',
        refresh: 'Refresh',
        footer: 'DSH Auto Recovery · v{version}',
        errorUnknown: 'Something went wrong. Please try again.',
        errorNetwork: 'Cannot reach DSH. Make sure the app is still running.',
        errorRetryLimit: 'Maximum attempts must be a whole number from 1 to 10',
        errorDelay: 'The wait must be between 250 and 300000 ms',
        errorMaxDelay: 'Maximum wait must be 500–900000 ms and at least the first wait',
        errorStartupDelay: 'Startup wait must be between 250 and 60000 ms',
        errorPromptEmpty: 'Continuation prompt cannot be empty',
        errorPromptLong: 'Continuation prompt cannot exceed 4000 characters',
        activeTitle: 'Running now',
        activeCount: '{n} conversation(s) running; failures will be handled automatically.',
        action_scheduled: 'Recovery scheduled',
        action_triggered: 'Continuation sent',
        action_recovered: 'Recovered',
        action_gaveUp: 'Stopped retrying',
        action_skipped: 'Skipped',
        action_triggerFailed: 'Send failed',
        action_cleared: 'Cleared',
        historyRecovered: 'Recovery #{attempt} completed this turn',
        historyGaveUpMax: 'Reached the maximum of {max} automatic recovery attempts',
        historyScheduledError: 'Attempt {attempt} will start in {seconds}s',
        historyScheduledInterrupted: 'Interruption detected; continuing in {seconds}s',
        historyScheduledStartup: 'Found a conversation interrupted by the last run; preparing to continue',
        historyResolveRetry: 'Could not open the session yet ({detail}); retrying in {seconds}s ({check}/{limit})',
        historySkippedMissing: 'Session does not exist: {detail}',
        historySkippedUnresolvable: 'Session still could not be opened after several attempts: {detail}',
        historySkippedBusy: 'The session is still running; no duplicate continuation was sent',
        historySkippedUnknown: 'The session log was unreadable; this recovery was abandoned',
        historyTriggerFailedMax: 'Could not send the continuation, and the retry limit has been reached',
        historyTriggeredManual: 'Recovery triggered manually',
        historyTriggeredAttempt: 'Automatic recovery attempt #{attempt} sent',
        historySkippedUserStop: 'Manual stops are not recovered automatically',
        refreshed: 'Refreshed',
        retryDeferred: 'Recovery is queued and will be tried again shortly',
        retryBusy: 'A recovery for this session is already in progress',
        gaveUpTitle: 'Stopped retrying',
        gaveUpHint: 'These sessions used up their automatic retry budget. Raise the budget or recover manually to try again.',
        sep: ': ',
        session: 'Session',
        active: 'Running',
        noActive: 'No conversations are running right now.',
        language: '中文',
        switchLang: '切换到中文',
      },
    }

    const CSS = `
.dshar-page{--dshar-accent:var(--dsw-alias-brand-primary,#4d6bfe);--dshar-accent-soft:color-mix(in srgb,var(--dshar-accent) 13%,transparent);--dshar-green:#16a36a;--dshar-amber:#d58a0b;--dshar-red:var(--dsw-alias-label-error,#dc4c4c);max-width:1040px;margin:0 auto;padding:8px 4px 40px;display:flex;flex-direction:column;gap:16px;color:var(--dsw-alias-label-primary,inherit);font:inherit;line-height:1.55}
.dshar-page *,.dshar-page *::before,.dshar-page *::after{box-sizing:border-box}
.dshar-hero{display:flex;gap:16px;align-items:flex-start;position:relative;padding:6px 2px 2px}
.dshar-hero-icon{flex:0 0 auto;width:54px;height:54px;border-radius:18px;display:grid;place-items:center;color:#fff;background:linear-gradient(140deg,#5b8cff,#3355e8 58%,#6e49e8);box-shadow:0 8px 22px color-mix(in srgb,var(--dshar-accent) 28%,transparent),inset 0 1px 0 rgba(255,255,255,.3)}
.dshar-hero-copy{min-width:0;flex:1}
.dshar-eyebrow{font-size:10px;font-weight:700;letter-spacing:.15em;color:var(--dsw-alias-label-tertiary,inherit);margin-bottom:2px}
.dshar-title{font-size:24px;line-height:1.3;font-weight:700;margin:0 0 6px;letter-spacing:-.02em}
.dshar-subtitle{margin:0;max-width:740px;color:var(--dsw-alias-label-secondary,inherit);font-size:13px}
.dshar-lang{flex:0 0 auto;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:transparent;color:inherit;border-radius:9px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer;opacity:.8}
.dshar-lang:hover{opacity:1;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08))}
.dshar-alert{display:flex;gap:10px;align-items:center;padding:11px 14px;border-radius:12px;font-size:13px;border:1px solid color-mix(in srgb,var(--dshar-red) 38%,transparent);background:color-mix(in srgb,var(--dshar-red) 9%,transparent);color:var(--dshar-red)}
.dshar-alert button{margin-left:auto;color:inherit;background:transparent;border:1px solid currentColor;border-radius:8px;padding:3px 9px;cursor:pointer;font:inherit;font-size:12px}
.dshar-status{display:flex;align-items:center;gap:16px;justify-content:space-between;padding:18px 20px;border-radius:18px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));background:linear-gradient(120deg,color-mix(in srgb,var(--dshar-accent) 10%,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06))),var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06)));position:relative;overflow:hidden}
.dshar-status::after{content:"";position:absolute;right:-40px;top:-72px;width:210px;height:210px;border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--dshar-accent) 18%,transparent),transparent 68%);pointer-events:none}
.dshar-status.is-off{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06));border-style:dashed}
.dshar-status-copy{position:relative;z-index:1;min-width:0;padding-right:8px}
.dshar-status-title{display:flex;align-items:center;gap:9px;font-weight:680;font-size:16px}
.dshar-status-hint{margin:4px 0 0 18px;font-size:12px;color:var(--dsw-alias-label-secondary,inherit)}
.dshar-pulse{width:9px;height:9px;border-radius:50%;background:var(--dshar-green);box-shadow:0 0 0 4px color-mix(in srgb,var(--dshar-green) 18%,transparent);flex:0 0 auto}
.dshar-status.is-off .dshar-pulse{background:var(--dsw-alias-label-tertiary,#999);box-shadow:none}
.dshar-status-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.dshar-chip{font-size:11px;border-radius:999px;padding:2px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.24));background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,transparent) 65%,transparent);color:var(--dsw-alias-label-secondary,inherit);white-space:nowrap}
.dshar-chip.is-on{border-color:color-mix(in srgb,var(--dshar-accent) 38%,transparent);color:var(--dshar-accent);background:var(--dshar-accent-soft)}
.dshar-switch-wrap{position:relative;z-index:1;display:flex;align-items:center;gap:9px;flex:0 0 auto;font-size:12px;cursor:pointer;user-select:none}
.dshar-switch{position:relative;display:inline-flex;width:40px;height:24px;flex:0 0 auto;cursor:pointer}
.dshar-switch input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.dshar-switch-track{position:absolute;inset:0;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#888) 40%,transparent);transition:background .18s ease}
.dshar-switch-track::after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.28);transition:transform .18s ease}
.dshar-switch input:checked+.dshar-switch-track{background:var(--dshar-accent)}
.dshar-switch input:checked+.dshar-switch-track::after{transform:translateX(16px)}
.dshar-switch input:focus-visible+.dshar-switch-track{outline:2px solid var(--dshar-accent);outline-offset:2px}
.dshar-switch input:disabled+.dshar-switch-track{opacity:.55;cursor:not-allowed}
.dshar-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.dshar-stat{padding:13px 15px;border-radius:14px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.18));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.05));min-width:0}
.dshar-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary,inherit);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshar-stat-value{display:flex;align-items:baseline;gap:7px;margin-top:4px;font-size:23px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums}
.dshar-stat-value small{font-size:10px;font-weight:500;color:var(--dsw-alias-label-tertiary,inherit)}
.dshar-stat.is-green .dshar-stat-value{color:var(--dshar-green)}
.dshar-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:start}
.dshar-card{border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045));border-radius:17px;padding:18px 19px;min-width:0}
.dshar-card-head{display:flex;align-items:flex-start;gap:10px;margin-bottom:14px}
.dshar-card-icon{width:29px;height:29px;border-radius:9px;display:grid;place-items:center;flex:0 0 auto;background:var(--dshar-accent-soft);color:var(--dshar-accent)}
.dshar-card-title{font-size:14px;font-weight:670;margin:0;line-height:1.35}
.dshar-card-hint{margin:2px 0 0;font-size:11.5px;color:var(--dsw-alias-label-secondary,inherit)}
.dshar-rows{display:flex;flex-direction:column}
.dshar-row{display:flex;gap:14px;align-items:center;justify-content:space-between;padding:11px 0;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.14))}
.dshar-row:first-child{border-top:0;padding-top:2px}
.dshar-row:last-child{padding-bottom:0}
.dshar-row-copy{min-width:0}
.dshar-row-title{font-size:12.5px;font-weight:600}
.dshar-row-desc{font-size:11.5px;color:var(--dsw-alias-label-secondary,inherit);margin-top:2px;line-height:1.5}
.dshar-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px 14px}
.dshar-field{min-width:0}
.dshar-field label{display:block;font-size:12px;font-weight:600;margin-bottom:5px}
.dshar-input-wrap{display:flex;align-items:center;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.04));overflow:hidden;transition:border-color .15s,box-shadow .15s}
.dshar-input-wrap:focus-within{border-color:var(--dshar-accent);box-shadow:0 0 0 3px var(--dshar-accent-soft)}
.dshar-input-wrap input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-size:13px;font-variant-numeric:tabular-nums;padding:7px 10px}
.dshar-input-suffix{font-size:10px;color:var(--dsw-alias-label-tertiary,inherit);padding-right:9px;white-space:nowrap}
.dshar-field-hint{font-size:10.5px;color:var(--dsw-alias-label-secondary,inherit);margin-top:5px;line-height:1.45}
.dshar-full{grid-column:1/-1}
.dshar-textarea{width:100%;min-height:144px;resize:vertical;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:11px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.04));color:inherit;font:inherit;font-size:12.5px;line-height:1.65;padding:11px 12px;outline:0;transition:border-color .15s,box-shadow .15s}
.dshar-textarea:focus{border-color:var(--dshar-accent);box-shadow:0 0 0 3px var(--dshar-accent-soft)}
.dshar-textarea-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:7px}
.dshar-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,inherit);font-variant-numeric:tabular-nums}
.dshar-link{appearance:none;border:0;background:transparent;padding:0;color:var(--dshar-accent);font:inherit;font-size:11.5px;cursor:pointer}
.dshar-link:hover{text-decoration:underline}
.dshar-link:disabled{opacity:.45;cursor:not-allowed;text-decoration:none}
.dshar-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.05));color:inherit;padding:7px 13px;font:inherit;font-size:12px;font-weight:560;cursor:pointer;white-space:nowrap;transition:background .15s,opacity .15s,transform .1s}
.dshar-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-3,rgba(127,127,127,.12))}
.dshar-btn:active:not(:disabled){transform:translateY(1px)}
.dshar-btn:disabled{opacity:.5;cursor:not-allowed}
.dshar-btn-primary{border-color:transparent;background:var(--dshar-accent);color:var(--dsw-alias-label-on-color,#fff);box-shadow:0 4px 12px color-mix(in srgb,var(--dshar-accent) 22%,transparent)}
.dshar-btn-primary:hover:not(:disabled){background:var(--dshar-accent);filter:brightness(1.07)}
.dshar-btn-danger{color:var(--dshar-red);border-color:color-mix(in srgb,var(--dshar-red) 30%,transparent);background:transparent}
.dshar-btn-sm{padding:4px 10px;font-size:11.5px;border-radius:8px}
.dshar-btn-icon{width:31px;height:31px;padding:0}
.dshar-pending-list{display:flex;flex-direction:column;gap:8px}
.dshar-pending{display:flex;align-items:center;gap:11px;padding:10px 12px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dshar-amber) 28%,var(--dsw-alias-border-l2) 70%,transparent);background:color-mix(in srgb,var(--dshar-amber) 7%,transparent)}
.dshar-pending-dot{width:8px;height:8px;border-radius:50%;background:var(--dshar-amber);flex:0 0 auto;animation:dshar-breathe 1.8s ease-in-out infinite}
@keyframes dshar-breathe{0%,100%{opacity:1}50%{opacity:.35}}
.dshar-pending-copy{min-width:0;flex:1}
.dshar-pending-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12.5px;font-weight:600}
.dshar-pending-sub{font-size:11px;color:var(--dsw-alias-label-secondary,inherit);margin-top:2px;overflow-wrap:anywhere}
.dshar-badge{display:inline-flex;align-items:center;border-radius:999px;padding:1px 8px;font-size:10.5px;font-weight:600;line-height:1.65;white-space:nowrap;border:1px solid transparent}
.dshar-badge.is-amber{color:var(--dshar-amber);background:color-mix(in srgb,var(--dshar-amber) 12%,transparent);border-color:color-mix(in srgb,var(--dshar-amber) 25%,transparent)}
.dshar-badge.is-green{color:var(--dshar-green);background:color-mix(in srgb,var(--dshar-green) 11%,transparent);border-color:color-mix(in srgb,var(--dshar-green) 25%,transparent)}
.dshar-badge.is-blue{color:var(--dshar-accent);background:var(--dshar-accent-soft);border-color:color-mix(in srgb,var(--dshar-accent) 25%,transparent)}
.dshar-badge.is-red{color:var(--dshar-red);background:color-mix(in srgb,var(--dshar-red) 10%,transparent);border-color:color-mix(in srgb,var(--dshar-red) 25%,transparent)}
.dshar-badge.is-gray{color:var(--dsw-alias-label-secondary,inherit);background:var(--dsw-alias-bg-layer-3,rgba(127,127,127,.1));border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.2))}
.dshar-empty{padding:14px 12px;border-radius:12px;border:1px dashed var(--dsw-alias-border-l2,rgba(127,127,127,.26));font-size:12px;color:var(--dsw-alias-label-secondary,inherit);text-align:center}
.dshar-active-line{font-size:12px;color:var(--dsw-alias-label-secondary,inherit);display:flex;align-items:center;gap:7px}
.dshar-history{display:flex;flex-direction:column}
.dshar-history-item{display:flex;gap:11px;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.14))}
.dshar-history-item:first-child{border-top:0;padding-top:0}
.dshar-history-item:last-child{padding-bottom:0}
.dshar-history-dot{width:7px;height:7px;border-radius:50%;margin-top:6px;flex:0 0 auto;background:var(--dsw-alias-label-tertiary,#999)}
.dshar-history-dot.is-green{background:var(--dshar-green)}
.dshar-history-dot.is-blue{background:var(--dshar-accent)}
.dshar-history-dot.is-amber{background:var(--dshar-amber)}
.dshar-history-dot.is-red{background:var(--dshar-red)}
.dshar-history-copy{min-width:0;flex:1}
.dshar-history-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.dshar-history-action{font-size:12px;font-weight:600}
.dshar-history-time{font-size:10.5px;color:var(--dsw-alias-label-tertiary,inherit);margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums}
.dshar-history-msg{font-size:11.5px;color:var(--dsw-alias-label-secondary,inherit);margin-top:2px;overflow-wrap:anywhere}
.dshar-history-label{font-size:10.5px;color:var(--dsw-alias-label-tertiary,inherit);margin-top:2px;overflow-wrap:anywhere}
.dshar-history-foot{display:flex;justify-content:center;margin-top:10px}
.dshar-savebar{position:sticky;bottom:10px;z-index:5;display:flex;align-items:center;gap:12px;justify-content:space-between;padding:10px 12px 10px 16px;border-radius:15px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.24));background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,#1e1e22) 88%,transparent);backdrop-filter:blur(18px);box-shadow:0 8px 28px rgba(0,0,0,.16)}
.dshar-save-state{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--dsw-alias-label-secondary,inherit);min-width:0}
.dshar-save-state.is-dirty{color:var(--dshar-amber)}
.dshar-save-state.is-saved{color:var(--dshar-green)}
.dshar-save-actions{display:flex;align-items:center;gap:7px;flex:0 0 auto}
.dshar-footer{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:0 4px;font-size:10.5px;color:var(--dsw-alias-label-tertiary,inherit)}
.dshar-footer-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.dshar-loading{display:flex;align-items:center;gap:10px;padding:28px 18px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2));border-radius:17px;color:var(--dsw-alias-label-secondary,inherit);font-size:13px}
.dshar-spinner{width:16px;height:16px;border-radius:50%;border:2px solid var(--dsw-alias-border-l3,rgba(127,127,127,.3));border-top-color:var(--dshar-accent);animation:dshar-spin .7s linear infinite;flex:0 0 auto}
@keyframes dshar-spin{to{transform:rotate(360deg)}}
.dshar-confirm{display:flex;align-items:center;gap:8px;padding:8px 10px 8px 13px;border-radius:11px;background:color-mix(in srgb,var(--dshar-red) 9%,transparent);border:1px solid color-mix(in srgb,var(--dshar-red) 28%,transparent);font-size:11.5px;flex-wrap:wrap}
.dshar-confirm span{flex:1;min-width:180px}
.dshar-toast{position:fixed;right:22px;bottom:22px;z-index:1000;display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:11px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));background:var(--dsw-alias-bg-layer-4,#25262b);color:var(--dsw-alias-label-primary,#fff);box-shadow:0 8px 30px rgba(0,0,0,.25);font-size:12px;animation:dshar-rise .18s ease-out}
@keyframes dshar-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.dshar-page button:focus-visible,.dshar-page a:focus-visible,.dshar-page input:focus-visible,.dshar-page textarea:focus-visible{outline:2px solid var(--dshar-accent);outline-offset:2px}
@media(max-width:760px){.dshar-grid{grid-template-columns:1fr}.dshar-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.dshar-status{align-items:flex-start;flex-direction:column}.dshar-title{font-size:21px}.dshar-savebar{align-items:flex-start;flex-direction:column}.dshar-save-actions{width:100%;justify-content:flex-end}}
@media(max-width:430px){.dshar-fields{grid-template-columns:1fr}.dshar-hero{gap:11px}.dshar-hero-icon{width:44px;height:44px;border-radius:14px}.dshar-card{padding:15px}.dshar-status{padding:15px}.dshar-row{gap:9px}}
@media(prefers-reduced-motion:reduce){.dshar-page *{animation:none!important;transition:none!important}}
`

    function ensureStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById('dsh-auto-recovery-style')) return
      const style = document.createElement('style')
      style.id = 'dsh-auto-recovery-style'
      style.textContent = CSS
      document.head.appendChild(style)
    }

    const ICONS = {
      shield: ['M12 3 4.5 6v5.2c0 4.4 3 8.2 7.5 9.8 4.5-1.6 7.5-5.4 7.5-9.8V6L12 3Z', 'm9 12 2.1 2.1L15.2 9.8'],
      bolt: ['m13 2-8 12h6l-1 8 9-13h-6l0-7Z'],
      clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3.1 2'],
      prompt: ['M5 5h14v14H5z', 'M8.2 9.2h7.6', 'M8.2 12.2h7.6', 'M8.2 15.2h4.2'],
      list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
      refresh: ['M20 11a8 8 0 0 0-14.7-3.4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14.7 3.4L20 15', 'M20 20v-5h-5'],
      play: ['m8 5 11 7-11 7V5Z'],
      check: ['m5 12.5 4.4 4.4L19 7.2'],
      alert: ['M12 4 3.5 19h17L12 4Z', 'M12 9.5v4.2', 'M12 16.5h.01'],
      save: ['M5 4h11l3 3v13H5V4Z', 'M8 4v5h7V4', 'M8 20v-6h8v6'],
      chevron: ['m6 9 6 6 6-6'],
      x: ['M6 6l12 12', 'M18 6 6 18'],
    }

    function Icon({ name, size = 16, strokeWidth = 1.8, style }) {
      const paths = ICONS[name] || ICONS.bolt
      return h(
        'svg',
        {
          width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': true, focusable: 'false', style,
        },
        ...paths.map((d, index) => h('path', { key: index, d })),
      )
    }

    function Switch({ checked, onChange, label, disabled = false }) {
      return h(
        'label',
        { className: 'dshar-switch' },
        h('input', {
          type: 'checkbox', role: 'switch', checked: !!checked, disabled,
          'aria-label': label,
          onChange: (event) => onChange(event.target.checked),
        }),
        h('span', { className: 'dshar-switch-track', 'aria-hidden': true }),
      )
    }

    function getInitialLanguage() {
      try {
        const language = (navigator.languages && navigator.languages[0]) || navigator.language || 'zh-CN'
        return String(language).toLowerCase().startsWith('zh') ? 'zh' : 'en'
      } catch {
        return 'zh'
      }
    }

    async function api(route, init) {
      let response
      try {
        response = await fetch(`${API}/${route}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          ...init,
          headers: { accept: 'application/json', ...(init && init.body ? { 'content-type': 'application/json' } : {}), ...(init && init.headers) },
        })
      } catch (error) {
        const wrapped = new Error('network')
        wrapped.network = true
        throw wrapped
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // handled below
      }
      if (!response.ok || !payload || payload.ok !== true) {
        const error = new Error(payload && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`)
        error.status = response.status
        throw error
      }
      return payload
    }

    function formatTime(timestamp, lang) {
      try {
        return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
          hour12: false,
        }).format(new Date(timestamp))
      } catch {
        return new Date(timestamp).toLocaleString()
      }
    }

    function formatHistoryMessage(item, lang, t) {
      const rawMessage = typeof item.message === 'string' ? item.message : ''
      const reason = typeof item.reason === 'string' ? item.reason : ''
      const key = typeof item.messageKey === 'string' ? item.messageKey : ''
      const knownKey = key && ((TEXT[lang] && TEXT[lang][key] !== undefined) || TEXT.zh[key] !== undefined)
      const params = item.messageParams && typeof item.messageParams === 'object' ? item.messageParams : {}
      const message = knownKey ? t(key, params) : rawMessage
      if (!message) return reason
      return reason && !message.includes(reason) ? `${message} — ${reason}` : message
    }

    function validateDraft(draft, t) {
      const isInt = (value) => typeof value === 'number' && Number.isInteger(value)
      if (!isInt(draft.maxRetries) || draft.maxRetries < 1 || draft.maxRetries > 10) return t('errorRetryLimit')
      if (!isInt(draft.baseDelayMs) || draft.baseDelayMs < 250 || draft.baseDelayMs > 300000) return t('errorDelay')
      if (!isInt(draft.maxDelayMs) || draft.maxDelayMs < 500 || draft.maxDelayMs > 900000 || draft.maxDelayMs < draft.baseDelayMs) return t('errorMaxDelay')
      if (!isInt(draft.startupDelayMs) || draft.startupDelayMs < 250 || draft.startupDelayMs > 60000) return t('errorStartupDelay')
      if (typeof draft.prompt !== 'string' || draft.prompt.trim().length === 0) return t('errorPromptEmpty')
      if (draft.prompt.trim().length > 4000) return t('errorPromptLong')
      return ''
    }

    function toneForAction(action) {
      if (action === 'recovered') return 'green'
      if (action === 'triggered') return 'blue'
      if (action === 'scheduled') return 'amber'
      if (action === 'gaveUp' || action === 'triggerFailed') return 'red'
      return 'gray'
    }

    function badgeTone(action) {
      const tone = toneForAction(action)
      return tone === 'blue' ? 'is-blue' : tone === 'green' ? 'is-green' : tone === 'amber' ? 'is-amber' : tone === 'red' ? 'is-red' : 'is-gray'
    }

    function Page({ initialLang }) {
      const [lang, setLang] = useState(initialLang)
      const t = useCallback((key, vars) => {
        let value = TEXT[lang] && TEXT[lang][key]
        if (value === undefined) value = TEXT.zh[key] !== undefined ? TEXT.zh[key] : key
        if (vars) for (const [name, replacement] of Object.entries(vars)) value = value.replace(`{${name}}`, String(replacement))
        return value
      }, [lang])

      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState('')
      const [formError, setFormError] = useState('')
      const [saving, setSaving] = useState(false)
      const [refreshing, setRefreshing] = useState(false)
      const [triggeringId, setTriggeringId] = useState('')
      const [toast, setToast] = useState('')
      const [showAll, setShowAll] = useState(false)
      const [confirmReset, setConfirmReset] = useState('')
      const [now, setNow] = useState(Date.now())
      const dirtyRef = useRef(false)
      const toastTimerRef = useRef(null)
      // Bumped whenever a write (save / retry-now / reset) is applied. A status
      // response that was in flight across a write is stale and is discarded,
      // so polling can never roll the page back to pre-write settings.
      const writeEpochRef = useRef(0)

      const notify = useCallback((message) => {
        setToast(message)
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
        toastTimerRef.current = setTimeout(() => setToast(''), 2800)
      }, [])

      const acceptStatus = useCallback((status, replaceDraft) => {
        setData(status)
        if (replaceDraft || !dirtyRef.current) {
          dirtyRef.current = false
          setDraft({ ...status.settings })
          setFormError('')
        }
      }, [])

      const load = useCallback(async (quiet = false) => {
        const epoch = writeEpochRef.current
        if (!quiet) setRefreshing(true)
        try {
          const status = await api('status', { method: 'GET' })
          if (writeEpochRef.current !== epoch) return
          acceptStatus(status, !quiet && !dirtyRef.current)
          setLoadError('')
          if (quiet) notify(t('refreshed'))
        } catch (error) {
          if (!quiet) setLoadError(error.message === 'network' ? t('errorNetwork') : (error.message || t('errorUnknown')))
        } finally {
          setLoading(false)
          setRefreshing(false)
        }
      }, [acceptStatus, notify, t])

      useEffect(() => {
        load(false)
      }, [load])

      useEffect(() => {
        const poll = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return
          const epoch = writeEpochRef.current
          api('status', { method: 'GET' })
            .then(status => {
              if (writeEpochRef.current !== epoch) return
              acceptStatus(status, false)
            })
            .catch(() => {})
        }, 3500)
        const tick = setInterval(() => setNow(Date.now()), 1000)
        return () => {
          clearInterval(poll)
          clearInterval(tick)
        }
      }, [acceptStatus])

      useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
      }, [])

      const settings = data ? data.settings : null
      const draftValue = draft || {}
      const dirty = !!data && !!draft && JSON.stringify(draft) !== JSON.stringify(settings)

      const updateDraft = useCallback((key, value) => {
        dirtyRef.current = true
        setDraft(previous => ({ ...(previous || {}), [key]: value }))
        setFormError('')
      }, [])

      const save = useCallback(async () => {
        if (!draft || saving) return
        const error = validateDraft(draft, t)
        if (error) {
          setFormError(error)
          return
        }
        setSaving(true)
        setFormError('')
        try {
          const payload = await api('settings', { method: 'POST', body: JSON.stringify(draft) })
          writeEpochRef.current += 1
          dirtyRef.current = false
          acceptStatus(payload.status, true)
          notify(t('saved'))
        } catch (err) {
          setFormError(err.message === 'network' ? t('errorNetwork') : (err.message || t('errorUnknown')))
        } finally {
          setSaving(false)
        }
      }, [acceptStatus, draft, notify, saving, t])

      const retryNow = useCallback(async (sessionId) => {
        if (triggeringId) return
        setTriggeringId(sessionId)
        try {
          const payload = await api('retry-now', { method: 'POST', body: JSON.stringify({ sessionId }) })
          writeEpochRef.current += 1
          acceptStatus(payload.status, false)
          notify(payload.sent ? t('historyTriggeredManual') : t('retryDeferred'))
        } catch (error) {
          if (error.status === 404) {
            notify(t('pendingEmpty'))
            load(true)
          } else if (error.status === 409) {
            notify(t('retryBusy'))
            load(true)
          } else {
            setFormError(error.message === 'network' ? t('errorNetwork') : (error.message || t('errorUnknown')))
          }
        } finally {
          setTriggeringId('')
        }
      }, [acceptStatus, load, notify, t, triggeringId])

      const reset = useCallback(async (scope) => {
        if (confirmReset !== scope) {
          setConfirmReset(scope)
          return
        }
        setConfirmReset('')
        try {
          const payload = await api('reset', { method: 'POST', body: JSON.stringify({ scope }) })
          writeEpochRef.current += 1
          acceptStatus(payload.status, false)
          notify(t(scope === 'logs' ? 'clearLogs' : 'resetStats'))
        } catch (error) {
          setFormError(error.message === 'network' ? t('errorNetwork') : (error.message || t('errorUnknown')))
        }
      }, [acceptStatus, confirmReset, notify, t])

      const history = useMemo(() => {
        const list = (data && Array.isArray(data.history)) ? data.history : []
        return showAll ? list : list.slice(0, 8)
      }, [data, showAll])

      const pending = (data && Array.isArray(data.pending)) ? data.pending : []
      const gaveUp = (data && Array.isArray(data.gaveUp)) ? data.gaveUp : []
      const active = (data && Array.isArray(data.active)) ? data.active : []
      const stats = (data && data.stats) || { errors: 0, interruptions: 0, attempts: 0, recovered: 0, gaveUp: 0, skipped: 0 }
      const queueCount = pending.length + gaveUp.length
      const enabledDraft = draftValue.enabled === true
      // The status card reports what is actually in effect on the server; only
      // the switches and inputs below edit the pending draft.
      const savedEnabled = !!settings && settings.enabled === true
      const numeric = (key) => ({
        type: 'number',
        value: draftValue[key] ?? '',
        min: key === 'maxRetries' ? 1 : key === 'baseDelayMs' ? 250 : key === 'maxDelayMs' ? 500 : 250,
        max: key === 'maxRetries' ? 10 : key === 'baseDelayMs' ? 300000 : key === 'maxDelayMs' ? 900000 : 60000,
        step: 1,
        onChange: (event) => {
          const raw = event.target.value
          updateDraft(key, raw === '' ? '' : Number(raw))
        },
      })

      const page = h(
        'div',
        { className: 'dshar-page' },
        h(
          'header',
          { className: 'dshar-hero' },
          h('div', { className: 'dshar-hero-icon' }, h(Icon, { name: 'shield', size: 29, strokeWidth: 1.9 })),
          h(
            'div',
            { className: 'dshar-hero-copy' },
            h('div', { className: 'dshar-eyebrow' }, t('eyebrow')),
            h('h1', { className: 'dshar-title' }, t('title')),
            h('p', { className: 'dshar-subtitle' }, t('subtitle')),
          ),
          h('button', {
            type: 'button', className: 'dshar-lang', title: t('switchLang'),
            onClick: () => setLang(previous => previous === 'zh' ? 'en' : 'zh'),
          }, t('language')),
        ),
        loadError && h(
          'div', { className: 'dshar-alert', role: 'alert' },
          h(Icon, { name: 'alert', size: 16 }),
          h('span', null, `${t('loadFailed')}${t('sep')}${loadError}`),
          h('button', { type: 'button', onClick: () => load(false) }, t('retryLoad')),
        ),
        formError && h(
          'div', { className: 'dshar-alert', role: 'alert' },
          h(Icon, { name: 'alert', size: 16 }),
          h('span', null, formError),
          h('button', { type: 'button', onClick: () => setFormError(''), 'aria-label': t('cancel') }, h(Icon, { name: 'x', size: 12 })),
        ),
        loading && !data && h('div', { className: 'dshar-loading' }, h('span', { className: 'dshar-spinner' }), t('loading')),
        data && draft && h(
          React.Fragment,
          null,
          h(
            'section',
            { className: `dshar-status${savedEnabled ? '' : ' is-off'}`, 'aria-label': 'status' },
            h(
              'div', { className: 'dshar-status-copy' },
              h('div', { className: 'dshar-status-title' }, h('span', { className: 'dshar-pulse' }), savedEnabled ? t('on') : t('off')),
              h('p', { className: 'dshar-status-hint' }, savedEnabled ? t('onHint') : t('offHint')),
              h(
                'div', { className: 'dshar-status-chips' },
                h('span', { className: `dshar-chip${savedEnabled && settings.onError ? ' is-on' : ''}` },
                  `${t('onError')} · ${savedEnabled && settings.onError ? 'ON' : 'OFF'}`),
                h('span', { className: `dshar-chip${savedEnabled && settings.onInterrupted ? ' is-on' : ''}` },
                  `${t('onInterrupted')} · ${savedEnabled && settings.onInterrupted ? 'ON' : 'OFF'}`),
                h('span', { className: 'dshar-chip' }, `${t('maxRetries')} · ${settings.maxRetries ?? '–'}`),
              ),
            ),
            h(
              'div', { className: 'dshar-switch-wrap' },
              h('span', null, t('enabled')),
              h(Switch, { checked: enabledDraft, label: t('enabled'), onChange: (value) => updateDraft('enabled', value) }),
            ),
          ),
          h(
            'div', { className: 'dshar-stats' },
            h(
              'div', { className: 'dshar-stat is-green' },
              h('div', { className: 'dshar-stat-label' }, t('statsRecovered')),
              h('div', { className: 'dshar-stat-value' }, stats.recovered, h('small', null, t('statSinceStart', { n: data.recoveredSinceStart ?? 0 }))),
            ),
            h(
              'div', { className: 'dshar-stat' },
              h('div', { className: 'dshar-stat-label' }, t('statsErrors')),
              h('div', { className: 'dshar-stat-value' }, stats.errors),
            ),
            h(
              'div', { className: 'dshar-stat' },
              h('div', { className: 'dshar-stat-label' }, t('statsInterrupted')),
              h('div', { className: 'dshar-stat-value' }, stats.interruptions),
            ),
            h(
              'div', { className: 'dshar-stat' },
              h('div', { className: 'dshar-stat-label' }, t('statsAttempts')),
              h('div', { className: 'dshar-stat-value' }, stats.attempts, h('small', null, `${t('statsGaveUp')} ${stats.gaveUp}`)),
            ),
          ),
          h(
            'div', { className: 'dshar-grid' },
            h(
              'section', { className: 'dshar-card' },
              h(
                'div', { className: 'dshar-card-head' },
                h('div', { className: 'dshar-card-icon' }, h(Icon, { name: 'bolt', size: 16 })),
                h('div', null, h('h2', { className: 'dshar-card-title' }, t('policy')), h('p', { className: 'dshar-card-hint' }, t('policyHint'))),
              ),
              h(
                'div', { className: 'dshar-rows' },
                [
                  ['onError', 'onErrorDesc', enabledDraft && draftValue.enabled],
                  ['onInterrupted', 'onInterruptedDesc', enabledDraft],
                  ['resumeOnUserStop', 'resumeOnUserStopDesc', enabledDraft && draftValue.onInterrupted],
                  ['skipSubagents', 'skipSubagentsDesc', enabledDraft],
                ].map(([key, description, available]) => h(
                  'div', { className: 'dshar-row', key },
                  h('div', { className: 'dshar-row-copy' },
                    h('div', { className: 'dshar-row-title' }, t(key)),
                    h('div', { className: 'dshar-row-desc' }, t(description)),
                  ),
                  h(Switch, { checked: !!draftValue[key], disabled: !available, label: t(key), onChange: (value) => updateDraft(key, value) }),
                )),
              ),
            ),
            h(
              'section', { className: 'dshar-card' },
              h(
                'div', { className: 'dshar-card-head' },
                h('div', { className: 'dshar-card-icon' }, h(Icon, { name: 'clock', size: 16 })),
                h('div', null, h('h2', { className: 'dshar-card-title' }, t('rhythm')), h('p', { className: 'dshar-card-hint' }, t('rhythmHint'))),
              ),
              h(
                'div', { className: 'dshar-fields' },
                h(
                  'div', { className: 'dshar-field dshar-full' },
                  h('label', { htmlFor: 'dshar-max-retries' }, t('maxRetries')),
                  h('div', { className: 'dshar-input-wrap' }, h('input', { id: 'dshar-max-retries', ...numeric('maxRetries') }), h('span', { className: 'dshar-input-suffix' }, '×')),
                  h('div', { className: 'dshar-field-hint' }, t('maxRetriesHint')),
                ),
                h(
                  'div', { className: 'dshar-field' },
                  h('label', { htmlFor: 'dshar-base-delay' }, t('baseDelay')),
                  h('div', { className: 'dshar-input-wrap' }, h('input', { id: 'dshar-base-delay', ...numeric('baseDelayMs') }), h('span', { className: 'dshar-input-suffix' }, t('ms'))),
                  h('div', { className: 'dshar-field-hint' }, t('baseDelayHint')),
                ),
                h(
                  'div', { className: 'dshar-field' },
                  h('label', { htmlFor: 'dshar-max-delay' }, t('maxDelay')),
                  h('div', { className: 'dshar-input-wrap' }, h('input', { id: 'dshar-max-delay', ...numeric('maxDelayMs') }), h('span', { className: 'dshar-input-suffix' }, t('ms'))),
                  h('div', { className: 'dshar-field-hint' }, t('maxDelayHint')),
                ),
                h(
                  'div', { className: 'dshar-field dshar-full' },
                  h('label', { htmlFor: 'dshar-startup-delay' }, t('startupDelay')),
                  h('div', { className: 'dshar-input-wrap', style: { maxWidth: '280px' } }, h('input', { id: 'dshar-startup-delay', ...numeric('startupDelayMs') }), h('span', { className: 'dshar-input-suffix' }, t('ms'))),
                  h('div', { className: 'dshar-field-hint' }, t('startupDelayHint')),
                ),
              ),
            ),
            h(
              'section', { className: 'dshar-card dshar-full', style: { gridColumn: '1 / -1' } },
              h(
                'div', { className: 'dshar-card-head' },
                h('div', { className: 'dshar-card-icon' }, h(Icon, { name: 'prompt', size: 16 })),
                h('div', null, h('h2', { className: 'dshar-card-title' }, t('promptTitle')), h('p', { className: 'dshar-card-hint' }, t('promptHint'))),
              ),
              h('textarea', {
                className: 'dshar-textarea', 'aria-label': t('promptTitle'),
                placeholder: t('promptPlaceholder'), maxLength: 4000,
                value: draftValue.prompt ?? '',
                onChange: (event) => updateDraft('prompt', event.target.value),
              }),
              h(
                'div', { className: 'dshar-textarea-foot' },
                h('span', { className: 'dshar-meta' }, `${String(draftValue.prompt || '').length} / 4000 ${t('chars')}`),
                h('button', {
                  type: 'button', className: 'dshar-link',
                  disabled: draftValue.prompt === DEFAULT_PROMPT,
                  onClick: () => updateDraft('prompt', DEFAULT_PROMPT),
                }, t('resetPrompt')),
              ),
            ),
            h(
              'section', { className: 'dshar-card', style: { gridColumn: '1 / -1' } },
              h(
                'div', { className: 'dshar-card-head' },
                h('div', { className: 'dshar-card-icon' }, h(Icon, { name: 'refresh', size: 16 })),
                h('div', null,
                  h('h2', { className: 'dshar-card-title' }, `${t('pendingTitle')}${queueCount > 0 ? ` · ${queueCount}` : ''}`),
                  h('p', { className: 'dshar-card-hint' }, active.length > 0 ? t('activeCount', { n: active.length }) : t('noActive')),
                ),
              ),
              queueCount === 0
                ? h('div', { className: 'dshar-empty' }, t('pendingEmpty'))
                : h(
                  'div', { className: 'dshar-pending-list' },
                  pending.map(item => {
                    const remaining = Math.max(0, Math.ceil((item.nextAt - now) / 1000))
                    const sending = triggeringId === item.sessionId
                    return h(
                      'div', { className: 'dshar-pending', key: item.sessionId },
                      h('span', { className: 'dshar-pending-dot' }),
                      h(
                        'div', { className: 'dshar-pending-copy' },
                        h('div', { className: 'dshar-pending-top' },
                          h('span', null, item.label || item.sessionId),
                          h('span', { className: `dshar-badge ${item.reason === 'error' ? 'is-red' : 'is-amber'}` },
                            t(item.reason === 'error' ? 'pendingReasonError' : 'pendingReasonInterrupted')),
                          h('span', { className: 'dshar-badge is-gray' }, t('attemptOf', { n: item.attempts + 1 })),
                        ),
                        h('div', { className: 'dshar-pending-sub' },
                          `${item.detail || ''}${item.detail ? ' · ' : ''}${remaining > 0 ? t('inSeconds', { n: remaining }) : t('inFlight')}`),
                      ),
                      h('button', {
                        type: 'button', className: 'dshar-btn dshar-btn-sm', disabled: !!triggeringId,
                        onClick: () => retryNow(item.sessionId),
                      }, h(Icon, { name: 'play', size: 11 }), sending ? t('triggering') : t('retryNow')),
                    )
                  }),
                  gaveUp.map(item => {
                    const sending = triggeringId === item.sessionId
                    return h(
                      'div', { className: 'dshar-pending is-gaveup', key: item.sessionId },
                      h('span', { className: 'dshar-pending-dot' }),
                      h(
                        'div', { className: 'dshar-pending-copy' },
                        h('div', { className: 'dshar-pending-top' },
                          h('span', null, item.label || item.sessionId),
                          h('span', { className: 'dshar-badge is-red' }, t('action_gaveUp')),
                          h('span', { className: 'dshar-badge is-gray' }, `#${item.attempt ?? 0}`),
                        ),
                        h('div', { className: 'dshar-pending-sub' }, item.detail || t('gaveUpHint')),
                      ),
                      h('button', {
                        type: 'button', className: 'dshar-btn dshar-btn-sm', disabled: !!triggeringId,
                        onClick: () => retryNow(item.sessionId),
                      }, h(Icon, { name: 'play', size: 11 }), sending ? t('triggering') : t('retryNow')),
                    )
                  }),
                ),
            ),
          ),
          h(
            'section', { className: 'dshar-card' },
            h(
              'div', { className: 'dshar-card-head' },
              h('div', { className: 'dshar-card-icon' }, h(Icon, { name: 'list', size: 16 })),
              h('div', null, h('h2', { className: 'dshar-card-title' }, t('historyTitle')), h('p', { className: 'dshar-card-hint' }, t('historyHint'))),
              h('button', {
                type: 'button', className: 'dshar-btn dshar-btn-sm dshar-btn-icon',
                style: { marginLeft: 'auto' }, title: t('refresh'), 'aria-label': t('refresh'),
                disabled: refreshing, onClick: () => load(true),
              }, h('span', { className: refreshing ? 'dshar-spinner' : '', style: { display: 'grid' } }, refreshing ? null : h(Icon, { name: 'refresh', size: 14 }))),
            ),
            history.length === 0
              ? h('div', { className: 'dshar-empty' }, t('historyEmpty'))
              : h(
                'div', { className: 'dshar-history' },
                history.map(item => h(
                  'div', { className: 'dshar-history-item', key: item.id || `${item.at}-${item.action}` },
                  h('span', { className: `dshar-history-dot ${toneForAction(item.action) === 'gray' ? '' : `is-${toneForAction(item.action)}`}` }),
                  h(
                    'div', { className: 'dshar-history-copy' },
                    h(
                      'div', { className: 'dshar-history-top' },
                      h('span', { className: `dshar-badge ${badgeTone(item.action)}` }, t(`action_${item.action}`)),
                      item.attempt > 0 && h('span', { className: 'dshar-history-label' }, `#${item.attempt}`),
                      h('span', { className: 'dshar-history-time' }, formatTime(item.at, lang)),
                    ),
                    h('div', { className: 'dshar-history-msg' },
                      formatHistoryMessage(item, lang, t)),
                    h('div', { className: 'dshar-history-label' }, `${t('session')} · ${item.label || item.sessionId || '—'}`),
                  ),
                )),
                (data.history || []).length > 8 && h(
                  'div', { className: 'dshar-history-foot' },
                  h('button', { type: 'button', className: 'dshar-link', onClick: () => setShowAll(value => !value) },
                    showAll ? t('showLess') : `${t('showAll')} (${data.history.length})`),
                ),
              ),
          ),
          h(
            'div', { className: 'dshar-savebar' },
            h(
              'div', { className: `dshar-save-state${dirty ? ' is-dirty' : formError ? '' : ' is-saved'}` },
              h(Icon, { name: dirty ? 'alert' : 'check', size: 14 }),
              h('span', null, dirty ? t('unsaved') : t('clean')),
            ),
            h(
              'div', { className: 'dshar-save-actions' },
              h('button', {
                type: 'button', className: 'dshar-btn', disabled: !dirty || saving,
                onClick: () => { dirtyRef.current = false; setDraft({ ...settings }); setFormError('') },
              }, t('cancel')),
              h('button', {
                type: 'button', className: 'dshar-btn dshar-btn-primary', disabled: !dirty || saving,
                onClick: save,
              }, saving ? h('span', { className: 'dshar-spinner', style: { width: '13px', height: '13px', borderTopColor: '#fff' } }) : h(Icon, { name: 'save', size: 14 }), saving ? t('saving') : t('save')),
            ),
          ),
          h(
            'footer', { className: 'dshar-footer' },
            h('span', null, t('footer', { version: data.plugin?.version || '0.1.8' })),
            h(
              'div', { className: 'dshar-footer-actions' },
              confirmReset === 'logs'
                ? h('div', { className: 'dshar-confirm' }, h('span', null, t('clearConfirm')), h('button', { type: 'button', className: 'dshar-btn dshar-btn-sm', onClick: () => setConfirmReset('') }, t('cancel')), h('button', { type: 'button', className: 'dshar-btn dshar-btn-sm dshar-btn-danger', onClick: () => reset('logs') }, t('confirm')))
                : h('button', { type: 'button', className: 'dshar-link', onClick: () => setConfirmReset('logs') }, t('clearLogs')),
              confirmReset === 'all'
                ? h('div', { className: 'dshar-confirm' }, h('span', null, t('resetConfirm')), h('button', { type: 'button', className: 'dshar-btn dshar-btn-sm', onClick: () => setConfirmReset('') }, t('cancel')), h('button', { type: 'button', className: 'dshar-btn dshar-btn-sm dshar-btn-danger', onClick: () => reset('all') }, t('confirm')))
                : h('button', { type: 'button', className: 'dshar-link', style: { color: 'var(--dshar-red)' }, onClick: () => setConfirmReset('all') }, t('resetStats')),
            ),
          ),
          toast && h('div', { className: 'dshar-toast', role: 'status' }, h(Icon, { name: 'check', size: 14 }), toast),
        ),
      )
      return page
    }

    const inject = ['slots']

    function apply(ctx) {
      try {
        ensureStyles()
        const initialLang = getInitialLanguage()
        const labelText = initialLang === 'zh' ? TEXT.zh.nav : TEXT.en.nav
        // DSH declares `settings.section` while the settings shell mounts, which
        // happens after client plugins boot. Registering directly here throws
        // "slot is not declared"; `slots.inject` waits for the declaration and
        // tears the entry down when the shell withdraws it.
        const stopWaiting = ctx.slots.inject('settings.section', () => {
          try {
            return ctx.slots.register(
              {
                name: 'settings.section',
                id: PLUGIN,
                order: 41,
                label: () => labelText,
              },
              () => h(Page, { initialLang }),
            )
          } catch (error) {
            console.error('[dsh-auto-recovery] settings page failed to mount', error)
            return () => {}
          }
        })
        ctx.effect(() => () => {
          try {
            if (typeof stopWaiting === 'function') stopWaiting()
          } catch {
            // ignore slot disposal failures
          }
        }, 'dsh-auto-recovery: settings page')
      } catch (error) {
        console.error('[dsh-auto-recovery] settings page failed to mount', error)
      }
    }

    return { name: PLUGIN, inject, apply }
  },
})
