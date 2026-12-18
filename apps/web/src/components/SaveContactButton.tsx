import { ContactRound } from "lucide-react";
import { useState } from "react";
import { saveBlob } from "../lib/files";
import {
  type ContactDetails,
  type ContactPhoneType,
  contactFile,
  prepareContact,
} from "../lib/vcard";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

export function SaveContactButton({ contact }: { contact: ContactDetails }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setEditing(true)}>
        <ContactRound size={16} /> Névjegy mentése
      </button>
      {editing ? <ContactDialog contact={contact} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

function ContactDialog({ contact, onClose }: { contact: ContactDetails; onClose: () => void }) {
  const toast = useToast();
  const [fields, setFields] = useState(() => prepareContact(contact));
  const [error, setError] = useState("");
  const set = (key: "namePrefix" | "familyName" | "givenName" | "phone" | "email", value: string) =>
    setFields((current) => ({ ...current, [key]: value }));
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!fields.familyName.trim() && !fields.givenName.trim()) {
      setError("Adj meg családnevet vagy utónevet.");
      return;
    }
    try {
      const file = contactFile(fields);
      saveBlob(file, file.name);
      onClose();
      toast("Névjegyfájl elkészült. Nyisd meg a telefonodon a névjegy hozzáadásához.");
    } catch {
      setError("A névjegy mentése nem sikerült. Próbáld újra.");
    }
  }
  return (
    <Modal
      open
      size="form"
      title="Névjegy adatainak ellenőrzése"
      onClose={onClose}
      footer={
        <>
          {error ? (
            <p role="alert" className="dialog-submit-error">
              {error}
            </p>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégsem
          </button>
          <button type="submit" form="contact-card-form" className="btn btn-primary">
            Névjegy letöltése
          </button>
        </>
      }
    >
      <p className="muted">
        Magyar névsorrend alapján töltöttük ki a mezőket. Összetett vagy külföldi névnél ellenőrizd
        a bontást. Itt csak a mentendő névjegy adatait módosítod.
      </p>
      <form id="contact-card-form" className="form-grid" onSubmit={save}>
        <label className="field full">
          <span className="field-label">Névelőtag</span>
          <input
            className="input"
            value={fields.namePrefix}
            onChange={(event) => set("namePrefix", event.target.value)}
            placeholder="Pl. Dr."
          />
        </label>
        <label className="field">
          <span className="field-label">Családnév</span>
          <input
            className="input"
            value={fields.familyName}
            onChange={(event) => set("familyName", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Utónév</span>
          <input
            className="input"
            value={fields.givenName}
            onChange={(event) => set("givenName", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Telefonszám</span>
          <input
            type="tel"
            className="input"
            value={fields.phone}
            onChange={(event) => set("phone", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Telefonszám típusa</span>
          <select
            className="select"
            value={fields.phoneType}
            onChange={(event) =>
              setFields((current) => ({
                ...current,
                phoneType: event.target.value as ContactPhoneType,
              }))
            }
          >
            <option value="cell">Mobil</option>
            <option value="work">Munkahelyi</option>
            <option value="home">Otthoni</option>
            <option value="other">Egyéb</option>
          </select>
        </label>
        <label className="field full">
          <span className="field-label">E-mail</span>
          <input
            type="email"
            className="input"
            value={fields.email}
            onChange={(event) => set("email", event.target.value)}
          />
        </label>
      </form>
    </Modal>
  );
}
