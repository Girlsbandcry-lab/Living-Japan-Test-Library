import { resolveAmbientVisualState, resolveDaypartFromState } from './shima-enaga-svg.js';

const sessionChanges = new Set(['ready', 'chat-changed', 'generation', 'actual', 'preview', 'generation-ended', 'refreshed']);
const composerIds = ['send_textarea', 'preview-input'];

// LJ-R32-AMBIENT: only the current message and the configured assistant history can contribute to the TN channel.
function recentMessages(engine, chat, depth, draft) {
  const messages = draft ? [{role:'user', content:draft}] : [];
  let remaining = depth;
  for (let i = chat.length - 1; i >= 0 && (remaining > 0 || !messages.length); --i) {
    const row = engine.normalizeMessage(chat[i]);
    if (!row || row.hidden) continue;
    if (row.role === 'assistant') {
      if (!remaining) break;
      --remaining;
    } else if (messages.length) continue;
    messages.push({role:row.role, content:row.text});
  }
  return messages.reverse();
}

// The shared clock gives an explicit time precedence. A newer filtered message can also describe light without a clock.
function withVisualDaypart(result, entries) {
  for (const entry of result.dayEntries ?? entries) {
    if ((entry.sourceEntry || entry) === result.sources?.timeRange) break;
    const timeRange = {raw:entry.text};
    if (resolveDaypartFromState({timeRange}) !== 'none') {
      return {...result, state:{...result.state, timeRange}};
    }
  }
  return result;
}

function visualEngine(engine) {
  const visual = Object.create(engine);
  visual.resolveLocationTimeFocusState = state => {
    const focus = engine.resolveLocationTimeFocusState(state);
    return focus && {internal_phase:focus.phase};
  };
  visual.resolveTimeStateDetailed = entries => withVisualDaypart(engine.resolveTimeStateDetailed(entries), entries);
  visual.plannedStoryTime = entries => {
    const timeline = engine.plannedStoryTime(entries);
    return timeline && {...timeline, anchor:withVisualDaypart(timeline.anchor, entries.slice(1))};
  };
  return visual;
}

export function createFloatingAmbient({doc, entry, getEngine, getChat}) {
  let engine, visual, settings, settingsKey, lastMessages, composer, timer;
  function sync() {
    clearTimeout(timer);
    const current = getEngine();
    if (current !== engine) {
      engine = current;
      visual = !engine.data.isolatedBoardRuntime || engine.data.packages.some(item => item.layer === 'TN')
        ? visualEngine(engine) : null;
      lastMessages = null;
    }
    const input = composer?.isConnected ? composer : composerIds.map(id => doc.getElementById(id)).find(el => el && !el.readOnly);
    const draft = !settings.skipUserLocationInput && !input?.readOnly ? input?.value?.trim() : '';
    const messages = visual ? recentMessages(engine, getChat(), settings.historyDepth, draft) : [];
    if (lastMessages && lastMessages.length === messages.length &&
        messages.every((row, i) => row.role === lastMessages[i].role && row.content === lastMessages[i].content)) return;
    lastMessages = messages;
    entry.setAmbientState(resolveAmbientVisualState(visual, messages, settings));
  }
  function onInput(event) {
    if (!composerIds.includes(event.target?.id) || event.target.readOnly || settings?.skipUserLocationInput || !visual) return;
    composer = event.target;
    clearTimeout(timer);
    timer = setTimeout(sync, 180);
  }
  doc.addEventListener('input', onInput);
  return {
    settingsChanged(raw = {}) {
      const subset = {historyDepth:raw.historyDepth, channelDepths:raw.channelDepths, skipUserLocationInput:raw.skipUserLocationInput,
        currentUserBoundary:raw.currentUserBoundary, channelTags:{TN:raw.channelTags?.TN}};
      const key = JSON.stringify(subset);
      if (key === settingsKey && getEngine() === engine) return;
      settingsKey = key;
      settings = getEngine().normalizeSettings(subset);
      lastMessages = null;
      sync();
    },
    sessionChanged(type) {
      if (type === 'user-message-sent' || type === 'generation-ended') entry.animateBird?.();
      if (sessionChanges.has(type)) sync();
    },
    destroy() { clearTimeout(timer); doc.removeEventListener('input', onInput); },
  };
}
