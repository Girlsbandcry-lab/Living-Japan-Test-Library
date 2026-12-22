import { startLivingJapan } from '../src/app.js';
import { createWorkflowData, createWorkflowStore, DEMO_CHAT } from '../src/workflow-demo-data.js';
import { createWorkflowDriver, revealWorkflowTarget, waitForWorkflow, workflowElementRendered, workflowTargetRect } from './workflow-actions.js';
import { workflowChapters } from './workflow-chapters.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const scope = params.get('scope') || 'all';
const role = params.get('role') === 'user' ? 'user' : 'author';
const theme = params.get('theme') === 'night' ? 'night' : 'day';
const layout = ['desktop', 'portrait', 'mobile'].includes(params.get('layout')) ? params.get('layout') : 'desktop';
const chapters = structuredClone(workflowChapters(scope, role));
if (layout!=='desktop') for (const chapter of chapters) for (const step of chapter.steps) {
  if (step.single) Object.assign(step,step.single);
}
const doneByChapter = chapters.map(() => new Set());
const examples = new Map();
const partner = window.frameElement;
const source = partner?.workflowConfig || parent.LivingJapanBridge?.engine?.data;
const protectedDocuments = new WeakSet();
const updates = { getState: () => ({ supported: false, version: '演示', available: false }), subscribe: () => () => {}, check: async () => ({ supported: false, available: false }) };
const isIntroRoute = scope === 'all' && (role === 'user' || role === 'author');
const CONFETTI_COLORS = ['#f59e0b', '#ef4444', '#10b981', '#3b82f6', '#a855f7', '#ec4899', '#eab308'];

let chapterIndex = 0, stepIndex = -1, pendingStep = 0;
let bridge, driver, practice = null, currentTarget = null, ringTarget = null;
let busy = false, checking = false, exited = false, ready = false, completed = false, completionSignaled = false;
let bonusUnlocked = false, celebrationShown = false;
// LJ-TOUR-MANUAL-START: each new tour waits until the reader chooses to play.
let playing = false, pendingAction = false, runNumber = 0, refreshTimer, playTimer, ringRequest;
let followRingUntil = 0;
let advancing = false;
const note = $('workflowNote');
const celebration = $('workflowCelebration');
let noteAnchor = null, dockTarget = null, saveNotePlace = null;

document.documentElement.dataset.theme = theme === 'night' ? 'dark' : 'light';
document.body.dataset.workflowRole = role;
const roleLabel = $('workflowRole');
if (roleLabel) roleLabel.textContent = role === 'user' ? '日常查用' : '作者建资料';
const signal = (name, detail) => partner?.dispatchEvent(new CustomEvent(name, { detail }));
const isCelebrating = () => Boolean(celebration && !celebration.hidden);

function renderSize() {
  const root = document.documentElement.style;
  const header = $('workflowChrome').getBoundingClientRect();
  const height = header.height + 'px';
  if(root.getPropertyValue('--workflow-top')!==height){root.setProperty('--workflow-top',height);scheduleRing();}
  return header;
}
const observer = new ResizeObserver(renderSize);
observer.observe($('workflowChrome'));

function blocker(event) {
  if (!event.isTrusted) return;
  const target = event.target;
  // The native submit belongs to the highlighted save button, even during a demonstration click.
  if (event.type==='submit' && event.submitter?.matches(chapters[chapterIndex]?.steps[stepIndex]?.target)
      && event.submitter.form===target && (pendingAction || busy)) return;
  const chrome = target.closest?.('#workflowChrome,#workflowNote,#workflowCelebration');
  const allowedPractice = !isCelebrating() && Boolean(practice && !busy && !checking && target.ownerDocument === practice.owner && target.closest?.(practice.selector));
  const halt = () => { event.preventDefault(); event.stopImmediatePropagation(); };
  if(event.type==='pointerdown'&&target.closest?.('#workflowChrome button,#workflowNote button,#workflowCelebration button')&&$('living-japan-floating-menu')?.hidden===false){
    event.stopPropagation();
    return;
  }
  if (event.type === 'keydown' && event.key === 'Escape' && (!allowedPractice || target.tagName!=='SELECT')) { halt(); exit(); return; }
  if (event.type === 'keydown' && event.key === 'Tab') {
    const focusable = 'button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]';
    const activeOverlay = isCelebrating() ? celebration : note;
    const allowed = !isCelebrating() && practice && !busy && !checking ? [...practice.owner.querySelectorAll(practice.selector)]
      .flatMap(node => node.matches(focusable) ? [node] : [...node.querySelectorAll(focusable)].filter(child => child.closest(practice.selector))) : [];
    const nav = [...new Set([...$('workflowChrome').querySelectorAll(focusable), ...(activeOverlay ? activeOverlay.querySelectorAll(focusable) : []), ...allowed])].filter(node => workflowElementRendered(node) && node.tabIndex >= 0);
    if (!nav.length) return;
    const index = nav.indexOf(target);
    const next = index < 0 ? event.shiftKey ? nav.length - 1 : 0 : (index + (event.shiftKey ? -1 : 1) + nav.length) % nav.length;
    halt(); nav[next].focus(); return;
  }
  if (allowedPractice && (event.type === 'pointerdown' || event.type === 'keydown')) setPlaying(false);
  if (chrome || allowedPractice) return;
  const interactive = target.closest?.('input,select,textarea,button,[contenteditable]');
  if (event.type === 'keydown' && !interactive && ['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  halt();
}

function protect(owner) {
  if (protectedDocuments.has(owner)) return;
  protectedDocuments.add(owner);
  for (const type of ['click', 'auxclick', 'dblclick', 'pointerdown', 'contextmenu', 'keydown', 'cancel', 'submit']) owner.addEventListener(type, blocker, true);
  owner.addEventListener('scroll', scheduleRing, true);
  if(owner!==document)owner.defaultView?.addEventListener('resize',scheduleRing);
}
protect(document);

function closeCelebration() {
  if (!celebration || celebration.hidden) return;
  celebration.hidden = true;
  $('workflowConfetti')?.replaceChildren();
}

function launchConfetti() {
  const host = $('workflowConfetti');
  if (!host) return;
  host.replaceChildren();
  for (let i = 0; i < 24; i++) {
    const piece = document.createElement('i');
    piece.style.setProperty('--x', `${4 + ((i * 37) % 92)}%`);
    piece.style.setProperty('--w', `${7 + (i % 4) * 2}px`);
    piece.style.setProperty('--h', `${12 + (i % 3) * 4}px`);
    piece.style.setProperty('--c', CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
    piece.style.setProperty('--d', `${2.1 + (i % 5) * 0.28}s`);
    piece.style.setProperty('--delay', `${(i % 6) * 0.08}s`);
    piece.style.setProperty('--drift', `${(i % 2 ? 1 : -1) * (18 + (i % 5) * 11)}px`);
    piece.style.setProperty('--rot', `${(i % 2 ? 1 : -1) * (360 + (i % 4) * 110)}deg`);
    host.append(piece);
  }
}

function openCelebration() {
  if (!celebration) { exit(); return; }
  clearTimeout(playTimer);
  playing = false;
  celebrationShown = true;
  note.hidden = true;
  setNoteShelf(0);
  $('workflowRing').hidden = true;
  if ($('workflowPointer')) $('workflowPointer').hidden = true;
  const badge = $('workflowCelebrateBadge');
  if (badge) badge.textContent = (role==='user'?'日常查用':'作者建资料')+' · '+chapters.length+' 章已完成';
  celebration.hidden = false;
  launchConfetti();
  controls();
  $('workflowOpenTips')?.focus({ preventScroll: true });
}

function openBonusTipsChapter() {
  closeCelebration();
  if (!bonusUnlocked) {
    const bonus = workflowChapters('tips', role)[0];
    if (!bonus) { exit(); return; }
    bonusUnlocked = true;
    chapters.push(bonus);
    doneByChapter.push(new Set());
    renderPicker();
  }
  const targetIndex = chapters.findIndex(item => item.id === 'tips');
  if (targetIndex >= 0) void changeChapter(targetIndex);
}

function setChatVisible(step) {
  document.body.classList.toggle('show-demo-chat', step.target==='#send_textarea' || step.result==='#send_textarea');
  renderSize();
}
async function reset(ticket) {
  currentTarget = null;
  $('workflowRing').hidden = true;
  closeCelebration();
  bridge?.destroy(); bridge=null; driver=null;
  const current=chapters[chapterIndex];
  // 各章只复用相同的初始资料，每次进入仍有独立的练习存档和运行页面。
  const kind=JSON.stringify([current.calendarEvent,current.climatePractice]);
  if(!examples.has(kind))examples.set(kind,createWorkflowData({ wrappers:source?.wrappers,layout,theme,role,calendarEvent:current.calendarEvent,climatePractice:current.climatePractice }));
  const fixture=examples.get(kind);
  const store = await createWorkflowStore(fixture.user);
  const initialChat = chapters[chapterIndex]?.demoChat ?? DEMO_CHAT;
  const priorReplies = (chapters[chapterIndex]?.demoHistory || []).map(mes => ({ is_user: false, mes }));
  const context = { chat: [...priorReplies, { is_user: true, mes: initialChat }] };
  $('send_textarea').value = initialChat;
  if (exited || ticket !== runNumber) return false;
  const temporary = await startLivingJapan({ baseUrl: new URL('../', import.meta.url), store, context, fetcher: fixture.fetcher, metroNames: {}, updates, workflowDemo: current.calendarPractice?{calendarPractice:true}:true });
  if (exited || ticket !== runNumber) { temporary.destroy(); return false; }
  bridge = temporary;
  await bridge.open();
  const activeFrame = () => document.querySelector('#living-japan-shell iframe:not([hidden])');
  const frame = await waitForWorkflow(activeFrame, '打开演示页面');
  await waitForWorkflow(() => frame.contentWindow?.LivingJapanView && !frame.contentDocument.getElementById('ljLoading'), '载入演示界面');
  if (exited || ticket !== runNumber) return false;
  protect(frame.contentDocument);
  frame.addEventListener('load', () => { if (frame.contentDocument) protect(frame.contentDocument); });
  driver = createWorkflowDriver({ bridge, getView: () => { const current = activeFrame(); return { ...current.contentWindow.LivingJapanView, uiDocument: current.contentDocument }; }, hostDocument: document, context });
  await driver.begin(current.begin);
  window.workflowDemo = { bridge, fixture, get driver() { return driver; }, get progress() { return { chapterIndex, stepIndex, busy:busy || checking || advancing, practice: Boolean(practice), pendingAction, completed, playing, role, celebrating: isCelebrating(), bonusUnlocked }; }, go };
  renderSize();
  return true;
}

function scheduleRing() {
  if(exited||ringRequest)return;
  ringRequest=requestAnimationFrame(()=>{ringRequest=null;positionRing();});
}

// LJ-TOUR-NEAR-NOTE: use the exact visible box shared by the pointer and the step explanation.
function setNoteShelf(height) {
  const value = height + 'px';
  if (document.body.style.getPropertyValue('--workflow-shelf') === value) return;
  document.body.style.setProperty('--workflow-shelf', value);
  scheduleRing();
}

function placeNote(rect, target, phase, header) {
  if (isCelebrating()) {
    note.hidden = true;
    setNoteShelf(0);
    return;
  }
  note.dataset.phase = phase;
  note.hidden = false;
  if (busy) return;
  // Keep the confirmation where the reader clicked when a save bar disappears.
  const manualSave = !playing && chapters[chapterIndex]?.steps[stepIndex]?.id==='save';
  if (manualSave && saveNotePlace && ((!rect && pendingAction) || (completed && rect))) {
    const { placement, left, top } = saveNotePlace;
    if (placement === 'dock') {
      note.dataset.placement = 'dock';
      setNoteShelf(note.offsetHeight + 12);
      return;
    }
    const y = Math.min(top, innerHeight - 8 - note.offsetHeight);
    const overlaps = rect && left < rect.right && left + note.offsetWidth > rect.left &&
      y < rect.bottom && y + note.offsetHeight > rect.top;
    if (!overlaps && y >= header.bottom + 8) {
      note.dataset.placement = 'near';
      note.removeAttribute('data-side');
      note.style.left = left + 'px'; note.style.top = y + 'px';
      setNoteShelf(0);
      return;
    }
  }
  if (rect && dockTarget !== target) {
    const gap = 12, edge = 8;
    const minY = header.bottom + edge, maxY = innerHeight - edge;
    note.dataset.placement = 'near';
    const width = note.offsetWidth, height = note.offsetHeight;
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
    const x = clamp(cx - width / 2, edge, innerWidth - edge - width);
    const y = clamp(cy - height / 2, minY, maxY - height);
    const sides = {
      left: [rect.left - gap - width, y], right: [rect.right + gap, y],
      above: [x, rect.top - gap - height], below: [x, rect.bottom + gap],
    };
    const order = target.matches('[name="seasonNames"]') ? ['below','right','left','above']
      : innerWidth >= 650 ? ['right','left','above','below'] : ['above','below','right','left'];
    const side = order.find(key => {
      const [left, top] = sides[key];
      return left >= edge && top >= minY && left + width <= innerWidth - edge && top + height <= maxY;
    });
    if (side) {
      setNoteShelf(0);
      const [left, top] = sides[side];
      const horizontal = side === 'above' || side === 'below';
      note.dataset.side = side;
      note.style.left = left + 'px'; note.style.top = top + 'px';
      if (manualSave && pendingAction) saveNotePlace = { placement: 'near', left, top };
      const tip = clamp(horizontal ? cx - left : cy - top, 12, (horizontal ? width : height) - 12);
      note.style.setProperty('--note-tip', (tip - 6) + 'px');
      return;
    }
    dockTarget = target;
  }
  note.dataset.placement = rect ? 'dock' : 'waiting';
  if (manualSave && pendingAction && rect) saveNotePlace = { placement: 'dock' };
  note.removeAttribute('data-side');
  note.style.removeProperty('left'); note.style.removeProperty('top');
  setNoteShelf(note.offsetHeight + 12);
}

function positionRing() {
  const ring = $('workflowRing');
  const pointer = $('workflowPointer');
  if (isCelebrating()) {
    note.hidden = true;
    ring.hidden = true;
    if (pointer) pointer.hidden = true;
    return;
  }
  const target = practice?.target() || currentTarget;
  const phase = pendingAction ? (practice && !playing ? 'practice' : 'cue') : 'result';
  const chrome=$('workflowChrome');
  const header=renderSize();
  if (!busy && target !== noteAnchor) {
    noteAnchor = target;
    dockTarget = null;
    if (!saveNotePlace) setNoteShelf(0);
  }
  const canPoint=phase==='result'||!target?.matches(':disabled,[aria-disabled="true"]');
  const rect = !busy&&canPoint
    ? workflowTargetRect(target,document,{top:header.bottom,left:2,right:innerWidth-2,bottom:innerHeight-2}) : null;
  chrome.dataset.phase = rect ? phase : 'reading';
  placeNote(rect, target, phase, header);
  if (!rect) {
    ring.hidden = true;
    if (pointer) pointer.hidden = true;
    ringTarget = null;
    return;
  }
  const previouslyHidden = ring.hidden;
  ring.hidden = false;
  if (pointer) {
    pointer.hidden = phase === 'result';
    if (!pointer.hidden) Object.assign(pointer.style, { left: rect.x + 'px', top: rect.y + 'px' });
  }
  const reanimate = previouslyHidden || ringTarget !== target || ring.dataset.phase !== phase;
  ringTarget = target; ring.dataset.phase = phase;
  Object.assign(ring.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.right - rect.left + 'px', height: rect.bottom - rect.top + 'px' });
  if (reanimate) {
    // The reader drawer moves without triggering a resize. Follow its entrance on each paint.
    followRingUntil = performance.now() + 450;
    for (const animation of ring.getAnimations()) { animation.cancel(); animation.play(); }
    for (const animation of pointer?.getAnimations() || []) { animation.cancel(); animation.play(); }
  }
  if (performance.now() < followRingUntil) scheduleRing();
}

function shouldCelebrateOnFinish() {
  return isIntroRoute && completionSignaled && !bonusUnlocked && !celebrationShown && chapterIndex === chapters.length - 1;
}

function controls() {
  const chapter = chapters[chapterIndex];
  const last = chapter && stepIndex === chapter.steps.length - 1;
  $('workflowChrome').dataset.playing = String(playing);
  const finalChapter = chapterIndex === chapters.length - 1;
  const previous = $('workflowPrevious');
  previous.hidden = stepIndex <= 0;
  const locked = busy || checking || advancing;
  previous.disabled = locked || previous.hidden;
  const nextButton = $('workflowNext');
  const answer=practice?.answer?.();
  const nextLabel = pendingAction && !answer?.value ? '看这步示范' : '下一步';
  if (answer) {
    const help = answer.error || practice.hint;
    if ($('workflowStatus').textContent!==help) $('workflowStatus').textContent=help;
  }
  if (nextButton.textContent !== nextLabel) nextButton.textContent = nextLabel;
  const finishButton = $('workflowFinish');
  const finishLabel = shouldCelebrateOnFinish() ? '完成导览' : '结束并返回';
  if (finishButton.textContent !== finishLabel) finishButton.textContent = finishLabel;
  for (const [id, visible] of [
    ['workflowNext', pendingAction || (completed && !last)],
    ['workflowNextChapter', completed && last && !finalChapter],
    ['workflowFinish', completed && last && finalChapter],
  ]) {
    const button = $(id);
    button.hidden = !visible;
    button.disabled = !visible || locked || (button===nextButton && Boolean(answer?.error));
  }
  const play = $('workflowPlay');
  play.textContent = playing ? '暂停播放' : '自动播放';
  play.title = playing ? '停在这里，接下来按自己的速度看' : '自动做操作、翻到下一步，直到演示结束';
  play.setAttribute('aria-pressed', String(playing));
  play.disabled = advancing || isCelebrating() || !chapter || Boolean(last && completed && finalChapter && !shouldCelebrateOnFinish());
  const replay = $('workflowReplay');
  if (replay) { replay.hidden = isCelebrating() || !last || !completed; replay.disabled = locked; }
  const picker = $('workflowChapterSelect');
  if (picker) { picker.disabled = locked; picker.value = chapter ? chapter.id+'/'+(chapter.steps[stepIndex]?.section||0) : ''; }
  const progress = $('workflowProgress');
  if (progress) {
    progress.max = chapter?.steps.length || 1;
    progress.value = Math.max(0, stepIndex + (completed ? 1 : 0));
  }
  $('workflowPosition').textContent = chapter ? '第 ' + (chapterIndex + 1) + ' / ' + chapters.length + ' 章 · ' + Math.max(1, stepIndex + 1) + ' / ' + chapter.steps.length : '';
}

function schedulePlayback() {
  clearTimeout(playTimer);
  if (!playing || exited || busy || isCelebrating() || document.hidden) return;
  const chapter = chapters[chapterIndex];
  if (pendingAction) {
    playTimer = setTimeout(() => { if (playing && !document.hidden) void showPractice(true); }, currentTarget || practice?.target() ? 850 : 200);
  } else if (completed) {
    const canAdvance = stepIndex < chapter.steps.length - 1;
    if (!canAdvance && chapterIndex === chapters.length - 1) {
      if (shouldCelebrateOnFinish()) {
        const readingTime = Math.max(5000, Math.min(9500, (chapter.steps[stepIndex].text?.length || 0) * 85));
        playTimer = setTimeout(() => { if (playing && !document.hidden) openCelebration(); }, readingTime);
        return;
      }
      playing = false; controls(); return;
    }
    const readingTime = Math.max(6000, Math.min(12000, (chapter.steps[stepIndex].text?.length || 0) * 95));
    playTimer = setTimeout(() => {
      if (!playing || document.hidden) return;
      if (canAdvance) void go(stepIndex + 1);
      else changeChapter(chapterIndex + 1);
    }, readingTime);
  }
}

function setPlaying(value) {
  if (playing === value) return;
  playing = value;
  if (playing) saveNotePlace = null;
  if (pendingAction && practice) $('workflowStatus').textContent = practice.hint;
  if (completed) finishedStatus(completionSignaled);
  controls(); positionRing(); schedulePlayback();
}

function finishedStatus(routeComplete) {
  const chapter=chapters[chapterIndex], step=chapter.steps[stepIndex];
  const end=stepIndex===chapter.steps.length-1;
  const final=end && chapterIndex===chapters.length-1;
  const status=step.done || (final && routeComplete?'全部章节已看完。':end?'本章已看完。':playing?'稍后自动继续。':step.practice?'已完成，确认后再往下看。':'');
  $('workflowStatus').textContent=status;
}

function markDone(target) {
  practice = null; pendingAction = false;
  currentTarget = target || null;
  revealWorkflowTarget(target,document);
  completed = true;
  doneByChapter[chapterIndex].add(stepIndex);
  const mainCount = bonusUnlocked ? chapters.length - 1 : chapters.length;
  const routeComplete = scope === 'all' && chapters.slice(0, mainCount).every((row, i) => doneByChapter[i].size === row.steps.length);
  if (routeComplete && !completionSignaled) {
    completionSignaled = true;
    signal('lj-workflow-complete', { role });
  }
  finishedStatus(routeComplete);
  if (!busy) { controls(); positionRing(); schedulePlayback(); }
}

function stepFailure(error, chapter, index) {
  practice = null; pendingAction = false;
  setPlaying(false);
  currentTarget = null;
  $('workflowStatus').className = 'workflow-error';
  $('workflowStatus').textContent = '这一步暂时没有完成，点重试即可恢复。';
  $('workflowRetry').hidden = false;
  signal('lj-workflow-error', { message: error.message || String(error), chapter: chapter.id, step: index });
}

async function go(next, { restart = false } = {}) {
  const chapter = chapters[chapterIndex];
  if (busy || checking || exited || !chapter?.steps[next]) return false;
  closeCelebration();
  const rebuild = restart || !driver || next !== stepIndex + 1 || !completed;
  const ticket = ++runNumber;
  saveNotePlace = null;
  stepIndex = next;
  busy = true; completed = false; practice = null; pendingAction = false; currentTarget = null; pendingStep = next;
  clearTimeout(playTimer);
  $('workflowRetry').hidden = true;
  $('workflowStatus').className = '';
  $('workflowStatus').textContent = '正在准备示例…';
  const step = chapter.steps[next];
  $('workflowChapter').textContent = chapter.label || chapter.title;
  $('workflowTitle').textContent = step.title;
  $('workflowText').textContent = step.text;
  setChatVisible(step);
  controls(); positionRing();
  try {
    if (rebuild) {
      if (!(await reset(ticket))) return false;
      for (let index = 0; index < next; index++) {
        if (exited || ticket !== runNumber) return false;
        const prerequisite = chapter.steps[index];
        setChatVisible(prerequisite);
        await driver.perform(prerequisite);
      }
    }
    if (exited || ticket !== runNumber) return false;
    setChatVisible(step);
    if (!ready) { ready = true; signal('lj-workflow-ready'); }
    if (step.practice) {
      practice=await driver.preparePractice(step);
      if (exited || ticket!==runNumber) return false;
      // HM-OFFLINE-TOUR · 换步先收起上一张卡，避免旧按钮挡住新目标的命中点。
      note.hidden = true;
      pendingAction=true;
      $('workflowStatus').textContent=practice.hint;
      return true;
    }
    const result = await driver.perform(step);
    if (exited || ticket !== runNumber) return false;
    markDone(result.target);
    return true;
  } catch (error) {
    if (!exited && ticket === runNumber) stepFailure(error, chapter, next);
    return false;
  } finally {
    if (!exited && ticket === runNumber) { busy = false; controls(); positionRing(); schedulePlayback(); }
  }
}

async function checkPractice(confirm=false) {
  if (!practice || busy || checking || exited || isCelebrating()) return;
  const activity = practice;
  if (activity.answer) {
    const {value,error}=activity.answer();
    if (!confirm || !value || error) { controls();return; }
    activity.keep(value);
  }
  checking = true;
  try {
    if (!activity.verify()) return;
    await activity.after?.();
    if (!exited && activity === practice) markDone(driver.resultTarget(chapters[chapterIndex].steps[stepIndex]) || activity.target());
  } catch (error) {
    if (!exited && activity === practice) stepFailure(error, chapters[chapterIndex], stepIndex);
  } finally { checking = false; if (!exited) controls(); }
}

async function showPractice(automatic = false) {
  if (!pendingAction || busy || checking || exited) return;
  await checkPractice(automatic);
  if (!pendingAction || busy || checking || exited || document.hidden || (automatic && !playing)) return;
  busy = true; practice = null;
  $('workflowStatus').textContent = '正在演示这步操作…';
  controls(); positionRing();
  const chapter = chapters[chapterIndex];
  try {
    const result = await driver.perform(chapter.steps[stepIndex]);
    if (!exited) markDone(result.target);
  } catch (error) {
    if (!exited) stepFailure(error, chapter, stepIndex);
  } finally { busy = false; if (!exited) { controls(); positionRing(); schedulePlayback(); } }
}

// LJ-TOUR-MANUAL-CLICK: an exercise and turning its page require separate choices.
async function advanceFromCard() {
  if (advancing || busy || checking || exited) return;
  const last = stepIndex === chapters[chapterIndex].steps.length - 1;
  advancing = true;
  controls();
  try {
    if (pendingAction && practice?.answer?.().value) await checkPractice(true);
    if (pendingAction) {
      await showPractice();
      return;
    }
    if (exited || !completed) return;
    if (last) await changeChapter(chapterIndex + 1);
    else await go(stepIndex + 1);
  } finally {
    advancing = false;
    if (!exited) controls();
  }
}

function changeChapter(index,start=0) {
  if (busy || checking || exited || !chapters[index]?.steps[start]) return;
  closeCelebration();
  if (index===chapterIndex && stepIndex===start && completed) return;
  chapterIndex=index;
  stepIndex=-1;
  return go(start,{restart:true});
}

function cleanup() {
  exited = true; ++runNumber;
  observer.disconnect();
  clearInterval(refreshTimer);
  clearTimeout(playTimer);
  if(ringRequest)cancelAnimationFrame(ringRequest);
  bridge?.destroy(); bridge = null; driver = null; practice = null;
}

function exit() { cleanup(); signal('lj-workflow-exit'); }

const selector = $('workflowChapterSelect');
function renderPicker() {
  selector.replaceChildren();
  selector.closest('label').hidden=chapters.length===1 && chapters[0].sections.length<2;
  for (const [index,chapter] of chapters.entries()) {
    const group=document.createElement('optgroup');
    group.label=(scope==='all'?(index+1)+' · ':'')+chapter.label;
    for (const [i,section] of chapter.sections.entries()) {
      const option=document.createElement('option');
      option.value=chapter.id+'/'+i;
      option.textContent=(scope==='all'?chapter.label+' › ':'')+section.label;
      group.append(option);
    }
    selector.append(group);
  }
}
if(selector) {
  renderPicker();
  selector.addEventListener('change', () => {
    const [id,part]=selector.value.split('/');
    const index=chapters.findIndex(chapter=>chapter.id===id);
    setPlaying(false);
    changeChapter(index,chapters[index]?.sections[part]?.start);
  });
}
$('workflowPlay')?.addEventListener('click', () => setPlaying(!playing));
// When a keyboard action changes the card, keep the next available action in reach.
function bindCardButton(id, action) {
  $(id).addEventListener('click', async event => {
    if (event.detail > 1 || advancing) return;
    const keyboard = event.detail === 0 && document.activeElement === $(id);
    setPlaying(false);
    await action();
    if (keyboard && !exited && !isCelebrating() && ($(id).hidden || document.activeElement === document.body)) {
      note.querySelector('.primary:not([hidden]):not(:disabled)')?.focus({ preventScroll:true });
    }
  });
}
bindCardButton('workflowPrevious', () => go(stepIndex - 1));
bindCardButton('workflowNext', advanceFromCard);
bindCardButton('workflowRetry', () => go(pendingStep, { restart: true }));
bindCardButton('workflowNextChapter', advanceFromCard);
$('workflowFinish').addEventListener('click', () => {
  setPlaying(false);
  if (shouldCelebrateOnFinish()) openCelebration();
  else exit();
});
$('workflowOpenTips')?.addEventListener('click', () => { setPlaying(false); openBonusTipsChapter(); });
$('workflowCelebrateExit')?.addEventListener('click', exit);
$('workflowReplay')?.addEventListener('click', () => { setPlaying(false); void go(0, { restart: true }); });
$('workflowExit').addEventListener('click', exit);
window.addEventListener('pagehide', cleanup, { once: true });
window.addEventListener('resize', () => { saveNotePlace = null; dockTarget = null; setNoteShelf(0); renderSize(); scheduleRing(); });
document.addEventListener('visibilitychange', schedulePlayback);
refreshTimer = setInterval(() => { void checkPractice(); positionRing(); }, 160);
if (!chapters.length) {
  controls();
  $('workflowStatus').textContent = '没有找到这篇导览';
  signal('lj-workflow-error', { message: '没有找到这篇导览' });
} else void go(0, { restart: true });
