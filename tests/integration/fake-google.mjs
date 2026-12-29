/** Caricato con --import: Google Calendar in memoria per provare il processo intero. */
import { google } from 'googleapis';
import { fakeCalendar } from './salon.mjs';

const calendar = fakeCalendar();
google.auth.JWT.prototype.authorize = async () => ({});
google.calendar = () => calendar.api;
