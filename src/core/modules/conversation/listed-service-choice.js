/** Scelta del trattamento con il numero della lista. Nessun uso di Ollama: passaggi deterministici. */
export function createModule(dependencies) {
  const { continueBooking, config, parseListIndex, pending, reply, validateProfessionalForService } = dependencies;
  return async function listed_service_choice({ client, chatId, msg, state, col, tools }) {
    const options = [state.ui?.lastServiceList, col.svcOptions, col.serviceOptions, state.options?.services, config?.services]
      .find(list => Array.isArray(list) && list.length) || [];
    const n = parseListIndex(msg, options.length);
    if (!Number.isFinite(n) || n < 1 || n > options.length) {
      return reply(client, chatId, `Scegli un numero da 1 a ${options.length}, oppure scrivi il nome del trattamento.`, { noFooter: true });
    }
    const chosen = options[n - 1];
    const service = typeof chosen === 'string' ? chosen : chosen?.name || chosen?.id || chosen?.title || String(chosen);

    const check = await validateProfessionalForService(service, col.professionalAny ? null : col.professionalEmail);
    if (!check.ok) {
      state.step = 'choose_service';
      pending.set(chatId, state);
      return reply(client, chatId, `${check.reason || 'Questo trattamento non lo fa la persona che hai scelto.'}\n\nScegline un altro.`, { noFooter: true });
    }
    col.service = service;
    return continueBooking(client, chatId, state, tools);
  };
}
