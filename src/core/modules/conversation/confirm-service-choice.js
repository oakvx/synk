/** "Ricostruzione" puo' voler dire piu' trattamenti: qui si sceglie quale, per numero o per nome. */
export function createModule(dependencies) {
  const { continueBooking, parseListIndex, pending, reply } = dependencies;
  const plainText = text => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return async function confirm_service_choice({ client, chatId, msg, state, col, pureNumber, tools }) {
    const options = Array.isArray(col.serviceCandidates) ? col.serviceCandidates : [];
    if (!options.length) {
      state.step = 'collect';
      pending.set(chatId, state);
      return reply(client, chatId, 'Scrivimi di nuovo il trattamento che ti serve.', { noFooter: true });
    }
    const text = plainText(msg);
    const chosen = pureNumber.test(String(msg || '').trim()) ? options[parseListIndex(msg, options.length) - 1] :
      options.find(name => plainText(name) === text) || options.find(name => text.length > 2 && plainText(name).includes(text));
    if (!chosen) return reply(client, chatId, `Scegli un numero da 1 a ${options.length}, oppure scrivi il nome del trattamento.`, { noFooter: true });
    col.service = String(chosen);
    col.serviceCandidates = null;
    return continueBooking(client, chatId, state, tools);
  };
}
