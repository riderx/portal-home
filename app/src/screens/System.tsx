// "Réglages" menu: the way back into the Portal's own system (Wi-Fi, Meta settings, Bluetooth, sound…).
// Reached from the ⚙ button on the home screen, or by holding volume − for 3 s / pressing both volume keys.
import { Button } from "../components/Button";
import { openSystemSettings, showFamilyInvite } from "../lib/assistant";
import { go } from "../lib/store";

export function SystemMenu() {
  return (
    <div className="screen system">
      <header className="bar bar-top">
        <Button icon="back" label="Retour" onPress={() => go("home")} />
        <h1 className="screen-title">Réglages</h1>
        <span className="bar-spacer" />
      </header>
      <div className="system-grid">
        <Button vertical icon="wifi" label="Wi-Fi" onPress={() => void openSystemSettings("wifi")} />
        <Button vertical icon="gear" label="Réglages du Portal" onPress={() => void openSystemSettings("all")} />
        <Button vertical icon="speaker" label="Son" onPress={() => void openSystemSettings("sound")} />
        <Button vertical icon="clear" label="Écran" onPress={() => void openSystemSettings("display")} />
        <Button vertical icon="phone" label="Bluetooth" onPress={() => void openSystemSettings("bluetooth")} />
        <Button vertical icon="people" label="Code famille" onPress={() => { go("home"); showFamilyInvite(); }} />
        <Button vertical icon="refresh" label="Administration" onPress={() => go("admin")} />
        <Button vertical tone="accent" icon="home" label="Accueil" onPress={() => go("home")} />
      </div>
      <p className="system-hint">Dans les réglages, le bouton maison en haut à gauche ramène ici.</p>
    </div>
  );
}
