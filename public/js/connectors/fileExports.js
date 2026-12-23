// Sources that arrive as a file the user exports: connect() opens the app's own file picker.
let chatPick = false;

/** Open the file picker. @param {boolean} [forChat] the user said the file is a chat, so it is private even if unrecognised */
export const openPicker = (forChat = false) => {
  chatPick = forChat;
  document.getElementById('file-input').click();
};
/** Whether the files just chosen were picked as a chat. */
export const isChatPick = () => chatPick;

export const whatsapp = { id: 'whatsapp', label: 'WhatsApp chat export', connect: () => openPicker(true) };
export const calendarFile = { id: 'ics', label: 'Google Calendar', connect: () => openPicker() };
