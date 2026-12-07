import { useEffect, useRef, useState } from 'react';
import { CLOUDFLARE_CHAT_MODEL_ID, CLOUDFLARE_CHAT_PRICING_URL } from '../ai/cloudflare-chat';
import type { LocalChatMessage } from '../ai/localChat';

type CloudflareChatConsentProps = {
  endpoint: string;
  messages: LocalChatMessage[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function CloudflareChatConsent({ endpoint, messages, busy, onCancel, onConfirm }: CloudflareChatConsentProps) {
  const [accepted, setAccepted] = useState(false);
  const dialogRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setAccepted(false);
  }, [endpoint, messages]);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) { event.preventDefault(); dialog.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog?.addEventListener('keydown', handleTab);
    return () => {
      dialog?.removeEventListener('keydown', handleTab);
      previousFocusRef.current?.focus();
    };
  }, []);

  useEffect(() => {
    if (busy) dialogRef.current?.focus();
  }, [busy]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [busy, onCancel]);

  const promptCharacters = messages.reduce((sum, message) => sum + message.content.length, 0);

  return (
    <div className="modal-backdrop cloudflare-chat-consent-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !busy) onCancel(); }}>
      <section ref={dialogRef} className="project-modal cloudflare-chat-consent-modal" role="dialog" aria-modal="true" aria-labelledby="cloudflare-chat-consent-title" aria-describedby="cloudflare-chat-consent-description" tabIndex={-1}>
        <div className="modal-head">
          <div>
            <span className="section-kicker">Permiso para esta solicitud</span>
            <h2 id="cloudflare-chat-consent-title">¿Enviar este prompt a Cloudflare?</h2>
          </div>
          <button type="button" className="icon-button" onClick={onCancel} disabled={busy} aria-label="Cancelar envío a Cloudflare">×</button>
        </div>
        <p id="cloudflare-chat-consent-description" className="cloudflare-chat-consent-copy">
          Sólo se enviará si marcas la casilla y eliges <strong>Enviar una vez</strong>. El contenido incluye las instrucciones del asistente, los mensajes previos permitidos por el alcance, la evidencia de proyectos que aparece abajo y tu pregunta. Cloudflare procesa el prompt y la respuesta; Glyphind no guarda prompts en el Worker.
        </p>
        <div className="cloudflare-chat-consent-meta">
          <div><span>Destino</span><code>{endpoint}</code></div>
          <div><span>Modelo</span><code>{CLOUDFLARE_CHAT_MODEL_ID}</code></div>
          <div><span>Incluye</span><strong>{messages.length} mensajes · {promptCharacters.toLocaleString('es-MX')} caracteres · respuesta de hasta 2.048 tokens</strong></div>
        </div>
        <p className="cloudflare-chat-consent-cost">
          Precio publicado: US$0,293 por millón de tokens de entrada y US$2,253 por millón de tokens de salida. El costo real depende del prompt y la respuesta. Workers AI publica 10.000 Neurons gratis al día; en Workers Paid, el exceso se cobra a US$0,011 por 1.000 Neurons. <a href={CLOUDFLARE_CHAT_PRICING_URL} target="_blank" rel="noreferrer">Consultar precios actuales</a>.
        </p>
        <div className="cloudflare-chat-prompt-preview" aria-label="Contenido íntegro que se enviará">
          {messages.map((message, index) => (
            <section className="cloudflare-chat-prompt-message" key={`${index}-${message.role}`}>
              <strong>{message.role === 'system' ? 'Instrucciones del sistema' : message.role === 'assistant' ? 'Mensaje previo del asistente' : 'Pregunta o mensaje previo'}</strong>
              <pre>{message.content}</pre>
            </section>
          ))}
        </div>
        <label className="cloudflare-chat-consent-check">
          <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} disabled={busy} />
          <span>Autorizo enviar a Cloudflare, sólo para este intento, todos los mensajes y el contexto que se muestran arriba.</span>
        </label>
        <div className="modal-foot">
          <span>Si cancelas, el borrador permanece aquí y no se envía nada.</span>
          <div>
            <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancelar</button>
            <button type="button" className="primary-button" onClick={onConfirm} disabled={!accepted || busy}>{busy ? 'Enviando…' : 'Enviar una vez'}</button>
          </div>
        </div>
      </section>
    </div>
  );
}
