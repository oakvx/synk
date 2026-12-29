'use strict';
/* primi passi: solo controlli misurati. una lettura fallita spegne anche quelli verdi di prima */

let onboardingRun = 0;
const STEP_IDS = ['database', 'activation', 'catalog', 'whatsapp', 'calendar', 'backup'];
const STEP_STATES = { done: ['A posto', 'is-good'], todo: ['Da fare', ''], attention: ['Da controllare', 'is-bad'], unknown: ['Non verificato', ''] };
const STEP_LINKS = { catalog: ['Vai ad Attività', 'attivita'], chats: ['Collega WhatsApp', 'impostazioni'], settings: ['Guarda le copie di sicurezza', 'impostazioni'] };

async function loadOnboarding() {
  const run = ++onboardingRun;
  const show = (done, summary, message, actions, rows) => {
    $('onboardingProgress').value = done;
    $('onboardingSummary').textContent = summary;
    $('onboardingMessage').textContent = message;
    fill($('onboardingActions'), ...actions);
    fill($('onboardingList'), ...rows);
  };
  try {
    const report = await bot('/api/onboarding');
    if (run !== onboardingRun) return;
    const steps = STEP_IDS.map(id => report.steps?.find(step => step.id === id));
    if (report.schema !== 1 || report.steps.length !== 6 || steps.some(step => !step || !STEP_STATES[step.status])) throw new Error('risposta non valida');
    const done = steps.filter(step => step.status === 'done').length, next = steps.find(step => step.status !== 'done');
    const link = next && Object.hasOwn(STEP_LINKS, next.page || '') ? STEP_LINKS[next.page] : null;
    $('onboardingCard').hidden = false;
    show(done, `${done} di 6`, next ? next.help : 'Tutto a posto. Prima di aprire ai clienti fai una prenotazione di prova dal tuo telefono.',
      link && link[1] !== APP.page ? [button(link[0], () => goTo(link[1]), { class: 'primary' })] : [],
      steps.map(step => el('div', { class: 'row' }, el('strong', { text: step.title }), el('b', { class: `tag ${STEP_STATES[step.status][1]}`, text: STEP_STATES[step.status][0] }), el('small', { text: step.help }))));
  } catch {
    if (run === onboardingRun) show(0, 'Controlli non disponibili', 'Non riesco a leggere lo stato. Riprova fra poco.', [], []);
  }
}
document.addEventListener('DOMContentLoaded', () => $('onboardingRefresh').addEventListener('click', event => void act(event.currentTarget, loadOnboarding)));
