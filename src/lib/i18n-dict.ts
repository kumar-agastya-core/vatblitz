/** German source text -> English. Add new UI strings here (and wrap them with t()). */
export const EN: Record<string, string> = {
  // Navigation & shell
  "Operativ": "Operations", "Einrichtung": "Setup", "Verwaltung": "Administration", "Insights": "Insights",
  "Dashboard": "Dashboard", "Mandanten": "Clients", "Fristen": "Deadlines", "Ausnahmen": "Exceptions", "Team-Auslastung": "Team workload",
  "Kontenrahmen & Tags": "Chart of accounts & tags", "Mandanten-Onboarding": "Client onboarding", "Plugin-Register": "Plugin registry", "Berichtsvorlagen": "Report templates",
  "Team": "Team", "Integrationen": "Integrations", "Kanzlei-Einstellungen": "Firm settings", "Compliance": "Compliance", "Aktivitätsprotokoll": "Activity log", "Benchmarking": "Benchmarking",
  "Suche: Mandanten, Rechnungen, Dokumente…": "Search clients, invoices, documents…", "Benachrichtigungen": "Notifications", "Keine neuen Meldungen": "No new notifications",
  "Abmelden": "Log out", "Lädt…": "Loading…", "Schließen": "Close", "Vatblitz": "Vatblitz",
  "{n} Fristen in den nächsten 7 Tagen": "{n} deadlines in the next 7 days", "{n} Integration(en) mit Problemen": "{n} integration(s) with problems", "{n} offene Ausnahmen": "{n} open exceptions",
  // Login
  "Buchhaltung und USt. für alle Mandanten, an einem Ort.": "Bookkeeping and VAT for every client, in one place.", "Lexware- und Bankdaten automatisch synchronisieren": "Sync Lexware and bank data automatically", "Fristen und Ausnahmen immer im Blick": "Keep deadlines and exceptions in view", "Berichte und Exporte mit einem Klick": "Reports and exports in one click",
  "Suchen…": "Search…", "Spalten": "Columns", "Spalten anzeigen": "Toggle columns", "Keine Ergebnisse": "No results", "{n} Einträge": "{n} entries", "Seite {p} von {n}": "Page {p} of {n}",
  "Name oder E-Mail suchen": "Search name or email", "Rolle ändern": "Change role",
  "Alle auswählen": "Select all", "Auswählen": "Select",
  "Altersgruppe": "Age group", "Ausnahme suchen": "Search exceptions",
  "Abrechnung suchen": "Search settlements",
  "Agenda": "Agenda", "Tag wählen": "Select a day", "{n} Fristen": "{n} deadlines", "Keine Fristen an diesem Tag": "No deadlines on this day",
  "Schwelle (3 Monate Burn)": "Threshold (3 months of burn)", "Prognose": "Forecast",
  "Heute": "Today", "Gestern": "Yesterday",
  "Offene Ausnahmen – letzte 30 Tage": "Open exceptions – last 30 days", "Offene Aufgaben pro Mitarbeiter": "Open tasks per team member", "Offene Ausnahmen + Fristen (7 Tage) + offene Abschlüsse": "Open exceptions + deadlines (7 days) + pending closes", "Keine Daten": "No data",
  "Beleg suchen": "Search vouchers", "Belegart": "Voucher type", "Zeige {n} von {total} Belegen – Zeitraum eingrenzen oder blättern": "Showing {n} of {total} vouchers – narrow the date range or page through",
  "Anmelden": "Log in", "E-Mail": "Email", "Passwort": "Password", "E-Mail oder Passwort falsch": "Wrong email or password", "Ungültige Eingabe": "Invalid input",
  // Generic
  "Aktion": "Action", "Aktionen": "Actions", "Aktiv": "Active", "Alle": "All", "Alle ansehen": "View all", "Allgemein": "General", "Alter": "Age", "Anzeigen": "Show", "Archiv": "Archive", "Archivieren": "Archive",
  "Archivieren?": "Archive?", "Bearbeiten": "Edit", "Beschreibung": "Description", "Datum": "Date", "Deaktivieren": "Deactivate", "Reaktivieren": "Reactivate", "Reaktivieren?": "Reactivate?", "Deaktivieren?": "Deactivate?", "Details": "Details",
  "Einstellungen": "Settings", "Einträge": "entries", "Entwurf": "Draft", "Erledigt": "Done", "Fehler": "Error", "Gespeichert": "Saved", "Ja": "Yes", "Nein": "No", "Name": "Name", "Notizen": "Notes", "Öffnen": "Open",
  "Registrieren": "Register", "Seite": "Page", "Speichern": "Save", "Standard": "Default", "Status": "Status", "Tage": "days", "Typ": "Type", "Version": "Version", "Versionen": "Versions", "Weiter": "Next", "Zurück": "Back", "Zeit": "Time", "Zeitraum": "Period",
  "Zuklappen": "Collapse", "Wählen…": "Select…", "Verwerfen": "Dismiss", "Veröffentlichen": "Publish", "Zurücksetzen": "Reset", "Ungültiges Datum": "Invalid date", "{n} Mandant(en)": "{n} client(s)", "plugin.upgraded": "Plugin upgraded", "Offene Aufgaben": "Open tasks", "Zugewiesener Buchhalter": "Assigned bookkeeper", "Override hinzufügen": "Add override", "Firmenweite Ausnahme zum Standard-Tag": "Firm-wide exception to the default tag",
  "Kohorten-Minimum": "Cohort low", "Kohorten-Maximum": "Cohort high", "Vergleich: Kohorte je Kennzahl": "Cohort comparison per metric", "integration.tested": "Connection tested", "post:/api/v1/integrations/test": "Connection tested", "Keine Treffer": "No results", "Seiten": "Pages", "Schritt": "Step", "von": "of", "ab": "from", "ausgewählt": "selected", "ausblenden": "hide", "anzeigen": "show", "Upgrade": "Upgrade", "Export": "Export", "Editor": "Editor", "Vorschau": "Preview",
  "CSV exportieren": "Export CSV", "Liste exportieren": "Export list", "Liste": "List", "Kalender": "Calendar", "Benutzerdefiniert": "Custom", "Dieser Monat": "This month", "Letzter Monat": "Last month", "Ziel": "Target", "Benutzer": "User", "Zugewiesen": "Assigned", "Zugewiesen an": "Assigned to",
  "Neu zuweisen": "Reassign", "Pflichtfeld": "Required field", "Ungültiger Wert": "Invalid value", "Validierungsfehler": "Validation error", "Interner Fehler": "Internal error", "Nachher:": "After:", "Vorher:": "Before:",
  // Dashboard
  "Was braucht heute Ihre Aufmerksamkeit?": "What needs your attention today?", "Aktive Mandanten": "Active clients", "Mandanten mit Prüfbedarf": "Clients needing review", "Fristen (7 Tage)": "Deadlines (7 days)", "Unter Liquiditätsschwelle": "Below cash-runway threshold",
  "Nächste 5 Fristen": "Next 5 deadlines", "Auslastung pro Buchhalter": "Workload per bookkeeper", "Nur für Admin/Prüfer sichtbar": "Visible to admins/reviewers only", "Top 10 offene Ausnahmen": "Top 10 open exceptions", "Letzte Aktivitäten": "Recent activity",
  "Mandant anlegen": "Add client", "Alle Mandanten": "All clients", "Keine Fristen im Zeitraum": "No deadlines in range", "Keine Ausnahmen offen": "No exceptions open", "Frist": "Deadline", "Ausnahme": "Exception", "Schwere": "Severity",
  // Clients
  "Mandant hinzufügen": "Add client", "Mandant suchen": "Search client", "Rechtsform": "Legal form", "Buchhalter": "Bookkeeper", "Branche": "Industry", "Buchhalter zuweisen": "Assign bookkeeper", "Methode": "Method", "USt": "VAT",
  "Zuletzt synchronisiert": "Last synced", "Vollständigkeit": "Completeness", "Kleinunternehmer": "Small business", "Mandant": "Client", "Name erforderlich (1–255 Zeichen)": "Name required (1–255 characters)",
  "{n} Mandant(en) archivieren?": "Archive {n} client(s)?", "Keine Mandanten gefunden – Filter zurücksetzen": "No clients match – clear filters", "Keine Mandanten": "No clients", "Keine Mandanten im Filter": "No clients in filter",
  // Deadlines
  "Fristtyp": "Deadline type", "überfällige Fristen – anzeigen": "overdue deadlines – show", "Überfällig": "Overdue",
  // Exceptions
  "Nach Schwere": "By severity", "Nach Alter": "By age", "{n} Tage": "{n} days", "Begründung (ein Satz)": "Reason (one line)", "Begründung erforderlich": "Reason required", "Ausnahme verwerfen": "Dismiss exception", "Gelöst": "Resolved",
  "Bankbuchung €{a} nicht zugeordnet seit {d}": "Bank txn €{a} unmatched since {d}",
  // Workload
  "Offene Ausnahmen": "Open exceptions", "Offene Abschlüsse": "Open period closes", "Kapazität": "Capacity", "Zuweisung": "Assignment", "Aktueller Buchhalter": "Current bookkeeper", "Erledigte Aufgaben pro Woche (8 Wochen)": "Tasks closed per week (8 weeks)", "KW-{n}": "Wk {n}",
  // Chart of accounts
  "Kontenrahmen-Standard": "Chart of accounts standard", "Zuletzt aktualisiert: {d}": "Last updated: {d}", "Konto suchen": "Search accounts", "Konto": "Account", "Bezeichnung": "Name", "BWA-Kategorie": "BWA category", "Verhaltens-Tag": "Behavioral tag",
  "– ungetaggt –": "– untagged –", "ungetaggt": "untagged", "Keine Konten gefunden": "No accounts found", "Änderungsverlauf": "Change history", "Diese Änderung wirkt sich auf": "This change affects", "Mandanten mit": "clients using", "aus.": ".",
  "Ich habe die Auswirkungen zur Kenntnis genommen": "I acknowledge the impact", "Kontenrahmen": "Chart of accounts",
  // Onboarding
  "Basisdaten": "Basic info", "Buchführung": "Accounting", "Umsatzsteuer": "VAT", "Quellsystem": "Source system", "Plugins": "Plugins", "Prüfen": "Review",
  "Mandantenname": "Client name", "Branche / Geschäftstyp": "Industry / business type", "z. B. ecommerce, restaurant": "e.g. ecommerce, restaurant", "Rechtsform erforderlich": "Legal form required", "Branche erforderlich": "Industry required",
  "Buchführungsart (Vorschlag: {s})": "Accounting method (suggested: {s})", "Geschäftsjahr beginnt im Monat": "Fiscal year starts in month", "Voranmeldungszeitraum": "Filing frequency", "Kleinunternehmer (§ 19 UStG)": "Small business (§ 19 UStG)",
  "Gültig ab": "Valid from", "Gültig bis": "Valid to", "Regelsatz %": "Standard rate %", "ermäßigt %": "Reduced rate %", "Lexware-Produkt": "Lexware product", "API-Schlüssel": "API key", "Exportdatei / Pfad": "Export file / path",
  "API-Zugang: Schlüssel in lexoffice unter Einstellungen → Public API erzeugen.": "API access: create a key in lexoffice under Settings → Public API.", "Desktop: Exportdatei hochladen/Pfad angeben (Export-basierte Synchronisierung).": "Desktop: upload the export file / provide its path (export-based sync).",
  "Verbindung testen": "Test connection", "Verbindung muss erfolgreich getestet werden": "Connection must be tested successfully", "Prüfer/Freigeber": "Reviewer / approver", "Noch keine Plugins im Register – Schritt kann übersprungen werden.": "No plugins in the registry yet – this step can be skipped.",
  "{m}, {skr}, GJ-Beginn {n}": "{m}, {skr}, fiscal year starts in month {n}", "Speichern und beenden": "Save and exit", "Verbindung": "Connection",
  "Zeiträume überschneiden sich: {a} / {b}": "Periods overlap: {a} / {b}", "{plugin}: {field} fehlt": "{plugin}: {field} is missing",
  // Plugins
  "Neues Plugin": "Add new plugin", "Neues Plugin registrieren": "Register new plugin", "Kategorie": "Category", "Noch keine Plugins registriert": "No plugins registered yet", "Aktuelle Version": "Current version", "Mandanten mit älterer Version": "Clients on older version",
  "Benötigte Zugangsdaten:": "Required credentials:", "Output-Contract:": "Output contract:", "Changelog:": "Changelog:", "Output-Contract-Version": "Output contract version", "Kennung (Slug)": "Identifier (slug)", "Zugangsdaten-Felder (kommagetrennt)": "Credential fields (comma-separated)",
  "{n} Mandanten ansehen": "View {n} clients", "Plugin": "Plugin", "Plugin nicht gefunden": "Plugin not found", "Plugin unbekannt": "Unknown plugin",
  // Report templates
  "Gilt für": "Applies to", "Abschnitte": "Sections", "Zuletzt geändert": "Last modified", "Liquiditätsreichweite": "Cash runway", "Marge nach Kanal": "Margin by channel", "Kostenquoten": "Cost ratios", "Auffälligkeiten": "Anomalies",
  "Reihenfolge (ziehen)": "Order (drag)", "Logo (Bild, max. 2 MB)": "Logo (image, max. 2 MB)", "Akzentfarbe": "Accent color", "Fußzeile / Haftungsausschluss": "Footer / disclaimer", "Als Standard festlegen": "Set as default", "Als neue Vorlage speichern": "Save as new template",
  "Einzelne Mandanten können unter „Profil & Einstellungen“ eine abweichende Vorlage erhalten.": "A specific client can be given a different template under “Profile & settings”.", "Monatsbericht – Beispiel GmbH": "Monthly report – Example GmbH", "(Platzhalterdaten)": "(placeholder data)", "(Kopie)": "(copy)",
  "Keine Vorlagen vorhanden": "No templates available", "Mindestens ein Abschnitt erforderlich": "At least one section is required", "Maximal 2 MB, nur Bilddateien": "Max. 2 MB, images only", "Nur Bilddateien erlaubt": "Images only", "Nur Bilder, maximal 2 MB": "Images only, max. 2 MB", "Berichtsvorlage": "Report template", "Vorlage nicht gefunden": "Template not found",
  // Team
  "Benutzer einladen": "Invite user", "Rolle": "Role", "Letzter Login": "Last login", "Rollenmatrix": "Role matrix", "Modul / Aktion": "Module / action", "Alle Rollenänderungen werden protokolliert.": "All role changes are logged.",
  "Mandanten (optional)": "Clients (optional)", "Einladung senden": "Send invitation", "Gültige E-Mail erforderlich": "Valid email required", "Admin": "Admin", "Prüfer": "Reviewer", "Nur Lesen": "Read-only",
  "Mandanten ansehen": "View clients", "Mandant bearbeiten": "Edit client settings", "Buchhalter neu zuweisen": "Reassign bookkeeper", "Ausnahmen lösen/verwerfen": "Resolve/dismiss exception", "Kontenrahmen-Tags bearbeiten": "Edit chart-of-accounts tag mapping", "Plugins aktivieren": "Activate/configure plugin",
  "Plugin-Typ registrieren": "Register new plugin type", "Periode sperren": "Lock a period", "Sperre aufheben": "Unlock a period", "GoBD-Export": "GoBD export", "Team verwalten / Einstellungen / Protokoll": "Manage team / settings / activity log", "Compliance ansehen": "View compliance center",
  "✓ (zugewiesen)": "✓ (assigned only)", "✓ (Begründung)": "✓ (with reason)",
  // Integrations
  "Letzte erfolgreiche Sync": "Last successful sync", "Letzter Fehler": "Last error", "Neu anmelden": "Re-authenticate", "Sync wiederholen": "Retry sync", "Protokoll": "Logs", "Keine Verbindungen": "No connections",
  "Verbindungen in Ordnung,": "connections healthy,", "benötigen Aufmerksamkeit": "need attention", "Schwelle für veraltete Sync (Stunden)": "Stale-sync threshold (hours)", "Sync-Protokoll – {name}": "Sync log – {name}", "Neu anmelden – {name}": "Re-authenticate – {name}",
  "Gelesen": "Pulled", "Geschrieben": "Pushed", "Noch keine Syncs": "No syncs yet", "Verbunden": "Connected", "Verbindung nicht gefunden": "Connection not found", "Verbindung fehlgeschlagen": "Connection failed", "Anmeldung fehlgeschlagen": "Authentication failed",
  "lexoffice: 401 Unauthorized – API-Schlüssel ungültig (Mock)": "lexoffice: 401 Unauthorized – invalid API key (mock)", "Lexware Desktop: keine Exportdatei hinterlegt (Mock)": "Lexware Desktop: no export file provided (mock)",
  // Settings
  "Kanzleiname": "Firm name", "Adresse": "Address", "Logo (Bild)": "Logo (image)", "Fristerinnerungen": "Deadline reminders", "Sync-Fehler": "Sync failures", "Alter offener Ausnahmen": "Exception age thresholds", "In-App": "In-app",
  "Buchführungs-Standards": "Accounting defaults", "Standard-Kontenrahmen (nur für neue Mandanten)": "Default SKR version (new clients only)", "Aufbewahrung": "Data retention", "Aufbewahrungsfrist (Jahre, GoBD-Minimum 10)": "Retention period (years, GoBD minimum 10)",
  "Berichts-Standards": "Report defaults", "Standardvorlage:": "Default template:", "(Änderung unter „Berichtsvorlagen“)": "(change under “Report templates”)", "Sicherheit": "Security", "2FA für alle Benutzer verpflichtend": "Require 2FA for all users", "Sitzungs-Timeout (Minuten)": "Session timeout (minutes)",
  "GoBD-Minimum: 10 Jahre": "GoBD minimum: 10 years",
  // Compliance
  "Mandanten mit aktueller Festschreibung": "Clients fully locked up to date", "Überfälliger Periodenabschluss": "Clients with overdue period close", "Offene GoBD-Exporte": "Open GoBD export requests", "Letzte Festschreibung": "Last locked period", "Offene Periode": "Open period status",
  "USt-Meldungen aktuell": "VAT filings up to date", "Im Plan": "On track", "Export für {name} gestartet": "Export started for {name}", "Export-Anfragen": "Export requests", "Keine Export-Anfragen": "No export requests", "Angefordert von": "Requested by",
  "Alarm-Schwelle": "Alert threshold", "Tage nach Monatsende bis „überfällig“": "Days past month-end before “overdue”", "Nur Admin/Prüfer": "Admins/reviewers only",
  // Activity log
  "Keine Einträge im Filter": "No entries in filter", "Kanzlei": "Firm", "Kontenrahmen-Konto": "Chart-of-accounts account", "Integration": "Integration",
  // Benchmarking
  "Größe": "Size", "Zeitverlauf": "Trend over time", "Datenschutz: Benchmarks werden nur bei mindestens 5 Mandanten pro Kohorte angezeigt.": "Privacy: benchmarks are only shown for cohorts of at least 5 clients.",
  "Für diese Kohorte liegen aus Datenschutzgründen keine Benchmarks vor (weniger als 5 Mandanten).": "No benchmarks are available for this cohort for privacy reasons (fewer than 5 clients).", "Kennzahl": "Metric", "Wert dieses Mandanten": "This client's value", "Kohorten-Median": "Cohort median", "Spanne": "Range",
  "Median je Kennzahl": "Median per metric", "Verlauf Median": "Median trend",
  // Server messages
  "Nicht angemeldet": "Not signed in", "Keine Berechtigung": "No permission", "Mandant ist Ihnen nicht zugewiesen": "Client is not assigned to you", "Mandant nicht gefunden": "Client not found", "Benutzer nicht gefunden": "User not found", "Frist nicht gefunden": "Deadline not found",
  "Ausnahme nicht gefunden": "Exception not found", "Konto nicht gefunden": "Account not found", "Bereits eingeladen oder aktiv": "Already invited or active", "Betroffene Mandanten haben sich geändert – bitte erneut bestätigen": "Affected clients have changed – please confirm again",
  "Eigenes Konto kann nicht herabgestuft/deaktiviert werden": "You cannot demote or deactivate your own account", "Sperren blockiert durch offene Ausnahmen mit hoher Schwere": "Locking is blocked by open high-severity exceptions", "Zielperson fehlt": "Target person is missing",
  "Buchhalter dürfen Sperren nicht aufheben": "Bookkeepers cannot unlock periods",
};

/** Used when the UI is German but the source key is not German (codes, English-source labels). */
export const DE_OVERRIDES: Record<string, string> = {
  "Changelog:": "Änderungsverlauf:", "Insights": "Einblicke", "Editor": "Editor", "Plugin": "Plugin",
  "login": "Anmeldung", "settings.changed": "Einstellungen geändert", "role.changed": "Rolle geändert", "client.created": "Mandant angelegt", "client.updated": "Mandant geändert", "client.archived": "Mandant archiviert", "client.reassigned": "Mandant neu zugewiesen",
  "account_mapping.updated": "Konto-Mapping geändert", "account_template.published": "Kontenrahmen veröffentlicht", "export.generated": "Export erzeugt", "period.locked": "Periode gesperrt", "period.unlocked": "Periode entsperrt",
  "plugin.activated": "Plugin aktiviert", "plugin.registered": "Plugin registriert", "deadline.done": "Frist erledigt", "exception.resolved": "Ausnahme gelöst", "exception.dismissed": "Ausnahme verworfen", "exception.reassigned": "Ausnahme neu zugewiesen",
  "user.invited": "Benutzer eingeladen", "user.status_changed": "Benutzerstatus geändert", "integration.reauthenticated": "Integration neu angemeldet", "integration.reauth_failed": "Neuanmeldung fehlgeschlagen", "integration.sync": "Integration synchronisiert",
  "report_template.created": "Berichtsvorlage erstellt", "integration.tested": "Verbindung getestet", "plugin.upgraded": "Plugin aktualisiert", "post:/api/v1/integrations/test": "Verbindung getestet", "report_template.updated": "Berichtsvorlage geändert",
  "lexoffice: 401 Unauthorized – API-Schlüssel ungültig (Mock)": "lexoffice: 401 Unauthorized – API-Schlüssel ungültig (Mock)",
};
// English labels for the codes above (EN side)
Object.assign(EN, {
  "login": "Login", "settings.changed": "Settings changed", "role.changed": "Role changed", "client.created": "Client created", "client.updated": "Client updated", "client.archived": "Client archived", "client.reassigned": "Client reassigned",
  "account_mapping.updated": "Account mapping updated", "account_template.published": "Chart of accounts published", "export.generated": "Export generated", "period.locked": "Period locked", "period.unlocked": "Period unlocked",
  "plugin.activated": "Plugin activated", "plugin.registered": "Plugin registered", "deadline.done": "Deadline completed", "exception.resolved": "Exception resolved", "exception.dismissed": "Exception dismissed", "exception.reassigned": "Exception reassigned",
  "user.invited": "User invited", "user.status_changed": "User status changed", "integration.reauthenticated": "Integration re-authenticated", "integration.reauth_failed": "Re-authentication failed", "integration.sync": "Integration synced",
  "report_template.created": "Report template created", "report_template.updated": "Report template updated",
});

// ---- Client workspace (12 pages) + client-level API messages ----
Object.assign(EN, {
  // workspace chrome
  "Übersicht": "Overview", "Berichte": "Reports", "Buchungen": "Ledger", "Einnahmequellen": "Income sources", "Belege & Rechnungen": "Documents & invoices", "Bank & Abgleich": "Bank & reconciliation", "USt & Compliance": "VAT & compliance", "Notizen & Aktivität": "Notes & activity", "Mandanten": "Clients",
  "Client workspace": "Client workspace", "Schnellzugriff": "Quick links", "Alle anzeigen": "View all", "Letzte Aktivitäten": "Recent activity", "Noch keine Aktivität": "No activity yet",
  // overview
  "Periode": "Period", "Offene Ausnahmen": "Open exceptions", "Nächste Frist": "Next deadline", "Synchronisierung": "Sync health", "Keine anstehenden Fristen": "No upcoming deadlines", "Keine Einnahmequelle verbunden": "No income source connected", "Plugin hinzufügen": "Add plugin",
  "Erstsynchronisierung läuft — {done} / {total} Belege verarbeitet, ca. {min} Min. verbleibend": "Initial sync running — {done} / {total} vouchers processed, about {min} min remaining",
  "Zuletzt synchronisiert: {d}": "Last synced: {d}", "high severity": "high severity", "Lexware Desktop (exportbasiert): keine automatische API-Synchronisierung für diesen Mandanten.": "Lexware Desktop (export-based): no automatic API sync for this client.",
  // reports
  "Dieses Quartal": "This quarter", "Dieses Jahr": "This year", "Letztes Jahr": "Last year", "Ohne Vergleich": "No comparison", "vs. Vorperiode": "vs. previous period", "vs. Vorjahr": "vs. previous year",
  "BWA / GuV": "BWA / P&L", "Bilanz": "Balance sheet", "Liquiditätsreichweite": "Cash runway", "Marge nach Kanal": "Margin by channel", "Kostenquoten & Benchmarking": "Cost ratios & benchmarking",
  "Erlöse": "Revenue", "Aufwand": "Expenses", "Ergebnis": "Result", "Position": "Line item", "Betrag": "Amount", "Vergleich": "Comparison", "Abweichung": "Variance", "unbewertet": "unrated", "Als PDF exportieren": "Export as PDF", "Keine Buchungen im Zeitraum": "No entries in this period",
  "Unbewertete Konten und nicht zugeordnete Kategorien sind in den Summen nicht enthalten, bis sie bewertet sind.": "Unrated accounts and unmapped categories are excluded from the totals until they are rated.",
  "Nicht fällig": "Not yet due", "1–30 Tage": "1–30 days", "31–60 Tage": "31–60 days", "61–90 Tage": "61–90 days", "> 90 Tage": "> 90 days", "Forderungen": "Receivables", "Verbindlichkeiten": "Payables", "Liquide Mittel": "Cash", "Darlehen": "Loans",
  "Forderungen (Altersstruktur)": "Receivables (aging)", "Verbindlichkeiten (Altersstruktur)": "Payables (aging)", "Anlagevermögen & Eröffnungsbilanz": "Fixed assets & opening balances", "Für Anlagevermögen (inkl. Abschreibungsplan) und Eröffnungsbilanzwerte liegt noch keine Datenquelle vor.": "There is no data source yet for fixed assets (incl. depreciation schedule) and opening balances.",
  "Kein Bankkonto verbunden – Liquiditätsreichweite nicht berechenbar": "No bank account connected – cash runway cannot be calculated", "Reichweite (Monate)": "Runway (months)", "Kontostand": "Balance", "Monatlicher Cash-Burn": "Monthly cash burn", "Kontostand (Verlauf und Prognose)": "Balance (history and projection)",
  "Abgleich-Abdeckung: {p} % der Bankbuchungen sind zugeordnet – die Reichweite kann ungenau sein.": "Reconciliation coverage: {p} % of bank transactions are matched – the runway may be inaccurate.",
  "Umsatz": "Revenue", "Kosten (Wareneinsatz & Gebühren)": "Costs (COGS & fees)", "Marge": "Margin", "Umsatz, Kosten und Marge je Kanal": "Revenue, costs and margin per channel", "Kanal": "Channel", "Kosten": "Costs", "Marge %": "Margin %",
  "Dieser Mandant": "This client", "Median": "Median", "Dieser Mandant vs. Kohorten-Median": "This client vs. cohort median", "Kein Vergleich (Kohorte unter 5 Mandanten)": "No comparison (cohort under 5 clients)", "Bilanz nur für bilanzierende Mandanten": "Balance sheet only for accrual-basis clients",
  // ledger
  "Aus Lexware synchronisierte Belege – die Datenquelle für alle Berichte": "Vouchers synced from Lexware – the data source for every report", "Konto": "Account", "Alle Belegarten": "All voucher types", "Alle Zeiträume": "All periods", "Nr.": "No.", "Kontakt": "Contact", "Offen": "Open", "nicht zugeordnet": "unmapped",
  "Ausgangsrechnung": "Sales invoice", "Ausgangsgutschrift": "Sales credit note", "Eingangsrechnung": "Purchase invoice", "Eingangsgutschrift": "Purchase credit note", "Bezahlt": "Paid", "Ausgeglichen": "Paid off", "Übertragen": "Transferred", "SEPA-Lastschrift": "SEPA direct debit",
  "Keine Belege im Filter": "No vouchers match the filter", "Noch keine Belege synchronisiert": "No vouchers synced yet", "Beleg": "Voucher", "Fällig": "Due", "Herkunft": "Origin", "Plugin: {name}": "Plugin: {name}", "Manueller Upload": "Manual upload", "Lexware-Synchronisation": "Lexware sync", "Übertragungsstatus": "Push status",
  "Verhaltens-Tag (Überschreibung)": "Behavioral tag (override)", "Standard: {tag}": "Default: {tag}", "Kein Tag (unbewertet)": "No tag (unrated)", "Wird nur bei uns gespeichert und nicht nach Lexware zurückgeschrieben.": "Stored on our side only and never written back to Lexware.", "Keine Berechtigung": "No permission", "In Lexware öffnen": "Open in Lexware",
  // exceptions
  "Alles, was eine menschliche Entscheidung braucht, bevor es in den Berichten zählt": "Everything that needs a human decision before it counts in reporting", "Nicht klassifiziert / unsicher": "Unclassified / low confidence", "Lexware-Synchronisierungsfehler": "Lexware sync errors", "Datenlücken": "Data gaps", "Synchronisierungsfehler": "Sync error",
  "Die Periodensperre ist blockiert, solange eine Ausnahme mit hoher Schwere offen ist.": "Period locking is blocked while a high-severity exception is open.", "Zur Periodensperre": "Go to period lock", "Keine offenen Klassifizierungen": "No open classifications", "Keine Synchronisierungsfehler": "No sync errors", "Keine Datenlücken": "No data gaps",
  "Quelle": "Source", "Lösen": "Resolve", "Ausnahme lösen": "Resolve exception", "Ausnahme gelöst": "Exception resolved", "Konto zuordnen": "Assign account", "Verhaltens-Tag (optional)": "Behavioral tag (optional)", "Die Zuordnung gilt für die gesamte Lexware-Kategorie und betrifft alle Belege mit dieser Kategorie.": "The mapping applies to the whole Lexware category and affects every voucher with that category.",
  "Zuordnen und lösen": "Assign and resolve", "VAT-Profil aktualisieren": "Update VAT profile", "Nur Admin": "Admin only", "Zu den Integrationen": "Go to integrations", "Zum Bankabgleich": "Go to bank reconciliation", "Notiz": "Note", "Bestätigen": "Acknowledge",
  "Kategorie „{category}“ ist keinem Konto zugeordnet (Beleg {voucher})": "Category “{category}” is not mapped to an account (voucher {voucher})", "Lexware-Zugang abgelaufen – bitte neuen API-Schlüssel hinterlegen": "Lexware access expired – please enter a new API key",
  "Lexware-Tarif ohne Buchhaltung (BOOKKEEPING) – Belegdaten sind eingeschränkt": "Lexware plan without bookkeeping (BOOKKEEPING) – voucher data is limited", "Lexware meldet Kleinunternehmer = {lexware}, VAT-Profil sagt {ours}": "Lexware reports small business = {lexware}, VAT profile says {ours}",
  "Keine erfolgreiche Synchronisierung seit über {h} Stunden": "No successful sync for more than {h} hours", "Plugin-Übertragung {id} ist unklar (pending > 1 Std.) – bitte in Lexware prüfen": "Plugin push {id} is unclear (pending > 1 h) – please check in Lexware", "Plugin-Beleg {id} weicht in Lexware ab oder fehlt": "Plugin voucher {id} differs in Lexware or is missing",
  "ja": "yes", "nein": "no", "aktuell": "current", "Bestätigt": "Acknowledged",
  // income
  "Was die verbundenen Plugins erfasst haben – bevor es im Hauptbuch verrechnet wird": "What the connected plugins captured – before it is netted into the ledger", "Nicht abgeglichen": "Unmatched", "Diese Einnahmequelle ist automatisiert — bitte nicht manuell in Lexware erfassen.": "This income source is automated — please do not enter it manually in Lexware.",
  "Noch keine Abrechnungen": "No settlements yet", "Referenz": "Reference", "Brutto": "Gross", "Gebühren": "Fees", "Erstattungen": "Refunds", "Netto": "Net", "Übertragung": "Push", "Alle Abrechnungen sind in Lexware bestätigt": "All settlements are confirmed in Lexware", "Fehler": "Error",
  // documents
  "Datei hierher ziehen oder auswählen": "Drag a file here or choose one", "PDF, JPG, PNG · max. 5 MB": "PDF, JPG, PNG · max. 5 MB", "Datei auswählen": "Choose file", "Prüfwarteschlange": "Review queue", "Verarbeitungsstatus": "Processing status", "Archiv": "Archive", "Datei": "File", "Lieferant": "Vendor", "In Prüfung": "In review", "Abgelehnt": "Rejected", "Freigegeben": "Approved",
  "Prüfen": "Review", "Keine Dokumente in Prüfung": "No documents in review", "Hochgeladen von": "Uploaded by", "Lexware-Status": "Lexware status", "Unsere Prüfung": "Our review", "Noch keine Dokumente hochgeladen": "No documents uploaded yet",
  "Ein Upload erzeugt in Lexware sofort einen Beleg im Status „unchecked“. Er bleibt aus Hauptbuch und Berichten ausgeschlossen, bis er hier freigegeben wird und auf „open“ wechselt.": "An upload immediately creates a voucher in Lexware with status “unchecked”. It stays excluded from the ledger and reports until it is approved here and moves to “open”.",
  "Suche nach Lieferant oder Datum": "Search by vendor or date", "Keine archivierten Dokumente": "No archived documents", "Periode gesperrt – schreibgeschützt": "Period locked – read-only", "Aufbewahrung: 10 Jahre (GoBD).": "Retention: 10 years (GoBD).", "Dokument prüfen": "Review document", "Betrag (EUR)": "Amount (EUR)", "Freigeben": "Approve", "Ablehnen": "Reject",
  "Eingang für Belege, die noch nicht in Lexware gebucht sind – erst nach Prüfung zählen sie": "Intake for documents not yet booked in Lexware – they only count after review", "Dokument zur Prüfung bereitgestellt": "Document queued for review", "Freigegeben – Beleg ist jetzt gebucht": "Approved – the voucher is now booked", "Nur PDF, JPG oder PNG erlaubt": "Only PDF, JPG or PNG allowed", "Maximal 5 MB": "Max. 5 MB",
  "Dokument nicht gefunden": "Document not found", "Bereits freigegeben": "Already approved", "Lexware ist nicht verbunden": "Lexware is not connected", "Beleg nicht gefunden": "Voucher not found", "Konto nicht gefunden": "Account not found",
  // bank
  "Tatsächlicher Kontostand und Darlehen – erstmals bei uns geführt, Lexware bietet dafür keine API": "Actual cash position and loans – tracked first-party, Lexware offers no API for this", "Bankfeed": "Bank feed", "Nicht zugeordnet": "Unmatched", "Noch kein Bankkonto verbunden": "No bank account connected yet", "Konto verbinden": "Connect account", "Konto verbunden": "Account connected", "Von Lexware abrufen": "Fetch from Lexware", "Wird abgerufen…": "Fetching…", "Lexware-Export gestartet – das dauert 1–2 Minuten": "Lexware export started – this takes 1–2 minutes", "Lexware-Daten aktualisiert": "Lexware data updated", "Export fehlgeschlagen": "Export failed",
  "Nur Admin kann ein Konto verbinden": "Only an admin can connect an account", "Keine Bankbuchungen": "No bank transactions", "Zuordnung": "Match", "Zugeordnet": "Matched", "Alle Bankbuchungen sind zugeordnet": "All bank transactions are matched", "Alter": "Age", "Zuordnen": "Match", "Bankbuchung zuordnen": "Match bank transaction", "Vorschläge": "Suggestions", "Keine passenden Belege gefunden": "No matching vouchers found",
  "Betrag weicht um {d} € ab. Trotzdem zuordnen?": "The amount differs by {d} €. Match anyway?", "Trotzdem zuordnen": "Match anyway", "Betrag weicht ab – Zuordnung trotzdem bestätigen?": "Amount differs – confirm the match anyway?", "Buchung nicht gefunden": "Transaction not found",
  "Darlehen hinzufügen": "Add loan", "Keine Darlehen erfasst": "No loans recorded", "Getilgt": "Paid off", "Ursprungsbetrag": "Original amount", "Restschuld": "Remaining balance", "Zinssatz": "Interest rate", "Nächste Rate": "Next payment", "Tilgungsplan": "Amortization schedule", "Kreditgeber": "Lender", "Ursprungsbetrag (EUR)": "Original amount (EUR)", "Zinssatz %": "Interest rate %",
  "Startdatum": "Start date", "Laufzeit (Monate)": "Term (months)", "Nächste Zahlung (heute oder später)": "Next payment (today or later)", "Muss heute oder in der Zukunft liegen": "Must be today or in the future", "Darlehen gespeichert": "Loan saved", "Darlehen nicht gefunden": "Loan not found", "Tilgung": "Principal", "Zinsen": "Interest", "Geplant": "Scheduled", 
  // vat & compliance
  "USt-Setup, Fristen, Periodensperren und GoBD-Export dieses Mandanten": "VAT setup, deadlines, period locks and GoBD export for this client", "USt-Profil": "VAT profile", "UStVA-Fristen": "VAT return deadlines", "Periodensperre": "Period lock", "GoBD-Export": "GoBD export",
  "Lexware meldet Kleinunternehmer = {lexware}, unser VAT-Profil sagt {ours}. Bitte klären – keine Seite wird automatisch überschrieben.": "Lexware reports small business = {lexware}, our VAT profile says {ours}. Please resolve – neither side is overwritten automatically.", "Voranmeldung": "Filing", "Regelsatz": "Standard rate", "Ermäßigt": "Reduced",
  "Neuen USt-Eintrag hinzufügen": "Add new VAT entry", "Nur Admin kann das USt-Profil ändern": "Only an admin can change the VAT profile", "Ermäßigter Satz %": "Reduced rate %", "Eintrag speichern": "Save entry", "Ende liegt vor dem Beginn": "End is before start", "Keine UStVA-Fristen": "No VAT return deadlines", "Erledigt von": "Completed by",
  "Sperren ist blockiert, solange Ausnahmen mit hoher Schwere offen sind.": "Locking is blocked while high-severity exceptions are open.", "Zu den Ausnahmen": "Go to exceptions", "Jahr": "Year", "Monat": "Month", "Periode sperren": "Lock period", "Noch keine Periode gesperrt": "No period locked yet", "Gesperrt am": "Locked on", "Gesperrt von": "Locked by", "Entsperr-Begründung": "Unlock reason",
  "Entsperren": "Unlock", "Entsperrt": "Unlocked", "Gesperrt": "Locked", "Periode gesperrt": "Period locked", "Periode entsperren": "Unlock period", "Begründung (wird protokolliert)": "Reason (will be logged)", "Sperre nicht gefunden": "Lock not found", "Neuen Export erzeugen": "Generate new export", "Noch keine Exporte": "No exports yet", "Download": "Download", "GoBD-Export erzeugen": "Generate GoBD export",
  "Von": "From", "Gültig bis (optional)": "Valid to (optional)", "Bis": "To", "Erzeugen": "Generate", "Export erzeugt": "Export generated", "Export nicht gefunden": "Export not found", "Kein Lexware-Profil verfügbar": "No Lexware profile available", "VAT-Profil an Lexware angepasst": "VAT profile aligned with Lexware", "Diese Ausnahme erlaubt keine Kontozuordnung": "This exception does not allow an account assignment",
  // deadlines
  "Gefilterte Sicht auf die Fristen dieses Mandanten": "Filtered view of this client's deadlines", "Keine überfälligen Fristen": "No overdue deadlines", "Noch keine erledigten Fristen": "No completed deadlines yet", "Rückgängig": "Undo", "Aufgaben": "Tasks", "Aufgabe hinzufügen": "Add task", "Keine Aufgaben": "No tasks", "Aufgabe nicht gefunden": "Task not found",
  // integrations
  "Die Verbindungen dieses Mandanten – Lexware und angeschlossene Einnahmequellen": "This client's connections – Lexware and attached income sources", "Lexware-Verbindung": "Lexware connection", "Plugin-Verbindungen": "Plugin connections", "Dieser Mandant nutzt Lexware Desktop (exportbasiert). Eine automatische API-Synchronisierung ist nicht verfügbar.": "This client uses Lexware Desktop (export-based). Automatic API sync is not available.",
  "Letzte Synchronisierung": "Last sync", "Lexware-Firma": "Lexware company", "Tarif / Funktionen": "Plan / features", "Webhooks aktiv: {n}": "Active webhooks: {n}", "Der Lexware-Tarif enthält BOOKKEEPING nicht – Belegdaten sind für diesen Mandanten eingeschränkt.": "The Lexware plan does not include BOOKKEEPING – voucher data is limited for this client.",
  "Hinweis: Der Firmenname in Lexware weicht vom Mandantennamen ab (kein Blocker, nichts wurde geändert).": "Note: the company name in Lexware differs from the client name (non-blocking, nothing was changed).", "Erstsynchronisierung": "Initial sync", "{done} / {total} Belege verarbeitet": "{done} / {total} vouchers processed", "Ältere Historie wird im Hintergrund nachgeladen – die Berichte sind bereits nutzbar.": "Older history is loading in the background – reports are already usable.",
  "Jetzt synchronisieren": "Sync now", "Bitte warten ({s} s)": "Please wait ({s} s)", "Synchronisierung gestartet": "Sync started", "Test-Ereignis senden (Mock)": "Send test event (mock)", "Test-Ereignis gesendet: {n}": "Test event sent: {n}", "API-Schlüssel ersetzen": "Replace API key", "Lexware verbinden": "Connect Lexware",
  "So finden Sie Ihren Schlüssel in Lexware: Erweiterungen → Public API.": "How to find your key in Lexware: Extensions → Public API.", "Mock-Modus: beliebiger Text außer „invalid“; „basic“ simuliert einen Tarif ohne Buchhaltung, „small“ einen Kleinunternehmer.": "Mock mode: any text except “invalid”; “basic” simulates a plan without bookkeeping, “small” a small-business client.",
  "Verbunden mit {name}": "Connected to {name}", "Tarif ohne BOOKKEEPING – Belegdaten eingeschränkt": "Plan without BOOKKEEPING – voucher data is limited", "Hinweis: Firmenname weicht vom Mandantennamen ab": "Note: company name differs from the client name", "Nur Admin kann den Schlüssel ändern": "Only an admin can change the key", "Verbunden – Erstsynchronisierung gestartet": "Connected – initial sync started", "Verbunden – Tarif ohne Buchhaltung": "Connected – plan without bookkeeping",
  "Version": "Version", "Verbunden seit": "Connected since", "Trennen": "Disconnect", "Plugin verbinden": "Connect plugin", "Plugin verbunden": "Plugin connected", "Plugin trennen?": "Disconnect plugin?", "Verbinden": "Connect", "Neuer API-Schlüssel erforderlich": "A new API key is required", "Bitte kurz warten – Synchronisierung läuft bereits": "Please wait – a sync is already running", "Nur im Mock-Modus verfügbar": "Only available in mock mode",
  "Lexware 401 Unauthorized": "Lexware 401 Unauthorized", "Lexware rate limit (429) – retries exhausted": "Lexware rate limit (429) – retries exhausted", 
  // notes & activity
  "Übergabenotizen und das Aktivitätsprotokoll dieses Mandanten": "Handoff notes and the activity log for this client", "Notizen": "Notes", "Aktivität": "Activity", "Notiz schreiben … mit @Name erwähnen": "Write a note … mention with @name", "Notiz hinzufügen": "Add note", "Angeheftete Übergabenotiz": "Pinned handoff note", "Noch keine Notizen": "No notes yet", "pin": "pin", "Notiz nicht gefunden": "Note not found",
  // settings
  "Konfiguration für diesen einen Mandanten": "Configuration for this one client", "Nur Admin kann Mandanteneinstellungen ändern": "Only an admin can change client settings", "Das Team hat sich geändert.": "The team has changed.", "Übergabenotiz hinzufügen": "Add a handoff note", "Stammdaten": "Basic info", "Branche": "Industry", "Buchführungsart": "Accounting method", "Berichtsvorlage": "Report template",
  "Vorlage": "Template", "Standard der Kanzlei": "Firm default", "Vorschau: {name}": "Preview: {name}", "Team": "Team", "Die neue Rechtsform legt üblicherweise eine andere Buchführungsart nahe. Trotzdem speichern?": "The new legal form usually implies a different accounting method. Save anyway?", "Eine Änderung der Buchführungsart oder des Kontenrahmens im laufenden Jahr beeinträchtigt die Berichtskontinuität. Fortfahren?": "Changing the accounting method or chart of accounts mid-year affects report continuity. Continue?",
  "„Prüfung nötig“ kann auch automatisch gesetzt werden (z. B. bei veralteter Synchronisierung).": "“Needs attention” can also be set automatically (e.g. on a stale sync).", "Kein Lexware-Zugang": "No Lexware access",
  // mock Lexware categories (shown in exception descriptions)
  "Erlöse 19 % USt": "Revenue 19% VAT", "Erlöse Dienstleistungen": "Service revenue", "Wareneinkauf": "Goods purchases", "Miete": "Rent", "Werbekosten": "Advertising", "Bürobedarf": "Office supplies", "Löhne und Gehälter": "Wages and salaries", "Sonstige betriebliche Aufwendungen": "Other operating expenses", "Neue Kategorie (nicht zugeordnet)": "New category (unmapped)",
  // shared shadcn labels / a11y
  "Close": "Close", "Loading": "Loading", "More": "More", "More pages": "More pages", "Next": "Next", "Previous": "Previous", "Go to next page": "Go to next page", "Go to previous page": "Go to previous page", "Sidebar": "Sidebar", "Toggle Sidebar": "Toggle sidebar", "Displays the mobile sidebar.": "Displays the mobile sidebar.", "breadcrumb": "breadcrumb", "pagination": "pagination", "Theme": "Theme", "demo: admin@demo.de": "demo: admin@demo.de",
  "blank": "blank", "unchecked": "unchecked", "open": "open", "Mock Company GmbH": "Mock Company GmbH",
  // activity labels
  "voucher.tag_overridden": "Voucher tag overridden", "document.uploaded": "Document uploaded", "document.approved": "Document approved", "document.rejected": "Document rejected", "bank.connected": "Bank connected", "bank.matched": "Bank transaction matched", "bank.unmatched": "Bank transaction unmatched", "loan.created": "Loan created", "loan.updated": "Loan updated",
  "vat_profile.added": "VAT profile added", "plugin.disconnected": "Plugin disconnected", "deadline.reopened": "Deadline reopened", "task.added": "Task added", "task.updated": "Task updated", "note.added": "Note added", "note.pinned": "Note pinned", "note.unpinned": "Note unpinned", "integration.simulated_event": "Test event simulated", "webhook.dropped": "Webhook dropped (verification failed)",
});
Object.assign(DE_OVERRIDES, {
  "Close": "Schließen", "Loading": "Lädt", "More": "Mehr", "More pages": "Weitere Seiten", "Next": "Weiter", "Previous": "Zurück", "Go to next page": "Zur nächsten Seite", "Go to previous page": "Zur vorherigen Seite", "Sidebar": "Seitenleiste", "Toggle Sidebar": "Seitenleiste umschalten", "Displays the mobile sidebar.": "Zeigt die mobile Seitenleiste an.", "breadcrumb": "Brotkrumen-Navigation", "pagination": "Seitennavigation", "Theme": "Design", "Client workspace": "Mandanten-Arbeitsbereich",
  "Lexware 401 Unauthorized": "Lexware 401 Unauthorized – Zugang verweigert", "Lexware rate limit (429) – retries exhausted": "Lexware-Ratenlimit (429) – Wiederholungen erschöpft", "high severity": "hohe Schwere", "pin": "anheften", "Download": "Herunterladen", "Median": "Median", "Version": "Version", "Team": "Team",
  "voucher.tag_overridden": "Beleg-Tag überschrieben", "document.uploaded": "Dokument hochgeladen", "document.approved": "Dokument freigegeben", "document.rejected": "Dokument abgelehnt", "bank.connected": "Bank verbunden", "bank.matched": "Bankbuchung zugeordnet", "bank.unmatched": "Bankzuordnung gelöst", "loan.created": "Darlehen angelegt", "loan.updated": "Darlehen geändert",
  "vat_profile.added": "USt-Profil ergänzt", "plugin.disconnected": "Plugin getrennt", "deadline.reopened": "Frist wieder geöffnet", "task.added": "Aufgabe hinzugefügt", "task.updated": "Aufgabe geändert", "note.added": "Notiz hinzugefügt", "note.pinned": "Notiz angeheftet", "note.unpinned": "Notiz gelöst", "integration.simulated_event": "Testereignis simuliert", "webhook.dropped": "Webhook verworfen (Prüfung fehlgeschlagen)",
});

Object.assign(EN, { "Materialaufwand": "Cost of materials", "Personalaufwand": "Personnel expenses", "Raumkosten": "Occupancy costs", "Werbe- und Reisekosten": "Advertising & travel", "Sonstige Kosten": "Other costs", "Umsatzerlöse": "Revenue (Umsatzerlöse)", "Privat": "Private", "Umsatzsteuer": "VAT" });

// ---- Plugin system: channel ownership, settlement batches, revenue categories ----
Object.assign(EN, {
  "Abgeglichen": "Reconciled", "Abrechnung": "Settlement", "Abrechnung ansehen": "View settlement", "Abweichung übernehmen und übertragen": "Accept difference and push", "Alle Abrechnungen sind abgeglichen": "All settlements are reconciled", "Auszahlung am": "Paid out on", "Bankzahlung": "Bank deposit", "Bankzuordnung": "Bank match",
  "Begründung": "Reason", "Belegt: {scope}": "Owns: {scope}", "Erlösart": "Revenue category", "Gesamt netto": "Total net", "Hinweis": "Note", "Kanal": "Channel", "Kanal (Channel-Scope)": "Channel (scope)", "Kanal: {scope}": "Channel: {scope}", "Noch nicht zugeordnet": "Not matched yet",
  "Positionen": "Line items", "Positionen je Erlösart": "Line items by revenue category", "Rohzeilen anzeigen ({n})": "Show raw lines ({n})", "Rohzeilen ausblenden": "Hide raw lines", "Sammelabrechnung (alle Belege dieser Abrechnung)": "Settlement batch (all vouchers of this settlement)", "Standard-Kanal (Channel-Scope)": "Default channel (scope)",
  "Summe der Positionen": "Sum of line items", "Zuordnung gelöst": "Match removed", "Zuordnung lösen": "Remove match", "{n} Zeilen": "{n} rows", "{n} Übertragung(en) ausstehend": "{n} push(es) pending", "{n} Übertragung(en) fehlgeschlagen": "{n} push(es) failed", 
  "Was die verbundenen Plugins erfasst haben – aufgeschlüsselt nach Erlösart, bevor es im Hauptbuch verrechnet wird": "What the connected plugins captured – broken down by revenue category, before it is netted into the ledger",
  "Die Abrechnung wird erst übertragen, wenn die Abweichung bewusst übernommen wird (Gesamtbetrag = Summe der Positionen).": "The settlement is only pushed once the difference is knowingly accepted (total = sum of line items).",
  "Nur Admin kann den Plugin-Katalog verwalten": "Only an admin can manage the plugin catalog",
  "Bruttoumsatz": "Gross sales", "Erstattung": "Refund", "Marktplatzgebühr": "Marketplace fee", "Zahlungsgebühr": "Processor fee", "Versanderlöse": "Shipping income", "Anpassung": "Adjustment",
  "Summe der Positionen {sum} € ≠ Gesamtbetrag {total} €": "Sum of line items {sum} € ≠ total {total} €", "Summe der Balance Transactions ≠ Auszahlungsbetrag ({d})": "Sum of balance transactions ≠ payout amount ({d})", "Fremdwährung {cur} wird nicht unterstützt": "Foreign currency {cur} is not supported", "Fremdwährung kann nicht übernommen werden": "A foreign-currency settlement cannot be accepted",
  "Abrechnung {id} ({plugin}): Summe der Positionen ({sum} €) weicht vom Gesamtbetrag ({total} €) ab": "Settlement {id} ({plugin}): sum of line items ({sum} €) differs from the total ({total} €)", "Payout {id}: Summe der Balance Transactions weicht vom Auszahlungsbetrag ab ({detail})": "Payout {id}: sum of balance transactions differs from the payout amount ({detail})",
  "Abrechnung {id} ({plugin}): Fremdwährung {cur} wird nicht unterstützt": "Settlement {id} ({plugin}): foreign currency {cur} is not supported", "Neue Beschreibung „{d}“ im Plugin {plugin} – bitte Zuordnung prüfen": "New description “{d}” in plugin {plugin} – please review its mapping",
  "Kanal {scope} ist bereits durch {plugin} belegt": "Channel {scope} is already owned by {plugin}", "Abrechnung ist als Abweichung markiert – zuerst die Ausnahme klären": "Settlement is flagged as a mismatch – resolve the exception first", "Abrechnung ist bereits einer anderen Buchung zugeordnet": "Settlement is already matched to another transaction",
  "Abrechnung nicht gefunden": "Settlement not found", "Diese Ausnahme betrifft keine Abrechnung": "This exception does not concern a settlement",
  "Erlöse Versandkosten": "Shipping income", "Erlösschmälerungen (Erstattungen)": "Revenue reductions (refunds)", "Verkaufsprovisionen (Marktplatz)": "Sales commissions (marketplace)", "Nebenkosten des Geldverkehrs (Zahlungsdienstleister)": "Bank & payment charges (payment processor)", "Sonstige Anpassungen (Plugin)": "Other adjustments (plugin)",
  "Kosten (Gebühren)": "Costs (fees)", "plugin.upgraded": "Plugin upgraded",
});

Object.assign(EN, { "Betragsabweichung": "Mismatch" });
Object.assign(DE_OVERRIDES, {});


Object.assign(EN, { "Ziel: 3 Monate Betriebskosten": "Target: 3 months of operating costs" });

// ---- Invoice automation (Lexware "Zu prüfen" inbox -> Claude -> voucher) ----
Object.assign(EN, {
  "Manuell prüfen": "Needs manual review", "Erneut versuchen": "Retry", "Grund": "Reason", "Zuletzt gesehen": "Last seen", "Nichts muss manuell geprüft werden": "Nothing needs manual review", "Lieferant: {v}": "Vendor: {v}", "Zur erneuten Verarbeitung vorgemerkt": "Queued for reprocessing",
  "Rechnungen, die die Automatisierung nicht selbst abschließen konnte (Ordner pdf/failed/ sowie Belege ohne Kontakt oder gesperrte Belege). Behoben? „Erneut versuchen“ legt das PDF zurück in den Posteingang.": "Invoices the automation could not finish on its own (the pdf/failed/ folder, plus vouchers without a contact and locked vouchers). Fixed? “Retry” puts the PDF back into the inbox.",
  "pdf/failed": "pdf/failed", "pdf/inbox": "pdf/inbox", "pdf/processed": "pdf/processed",
  // reasons (from the tool's own error-handling table)
  "Kein Kontakt": "No contact", "Übersprungen — Lieferant in Lexware anlegen, dann erneut ausführen": "Skipped — create the vendor in Lexware, then re-run",
  "Keine Rechnungsnummer": "No invoice number", "Übersprungen — Beleg bleibt unverändert, PDF in failed/": "Skipped — voucher left unchanged, PDF in failed/",
  "Gesperrt (403)": "Locked (403)", "Übersprungen — Beleg ist mit einer Banktransaktion verknüpft und bleibt unverändert": "Skipped — the voucher is linked to a bank transaction and left unchanged",
  "Extraktion fehlgeschlagen": "Extraction failed", "Claude-Extraktion fehlgeschlagen (Rate-Limit 429 wird automatisch bis zu 3× wiederholt; bei aufgebrauchtem Guthaben bricht sie mit Fehler ab)": "Claude extraction failed (a 429 rate limit is retried automatically up to 3×; with exhausted credit it stops with an error)",
  "Aktualisierung nicht erstellt": "Update not built", "Die Beleg-Aktualisierung konnte nicht erstellt werden": "The voucher update could not be built", "Update fehlgeschlagen": "Update failed", "Das Update in Lexware ist fehlgeschlagen": "The update in Lexware failed",
  "Unerwarteter Fehler": "Unexpected error", "Unerwarteter Fehler bei der Verarbeitung": "Unexpected error during processing", "Grund unbekannt": "Reason unknown", "Grund unbekannt – bitte das Protokoll des letzten Laufs prüfen": "Reason unknown – please check the log of the last run",
  // vendor rules
  "Lieferantenregeln (vendor_rules.md)": "Vendor rules (vendor_rules.md)", "Rechnungen jetzt verarbeiten": "Process invoices now", "Maximal 64 KB": "Max. 64 KB",
  "Freitext für die Rechnungs-Automatisierung: Regeln, wie bestimmte Lieferanten zu klassifizieren sind. Der Text geht unverändert als Kontext an Claude, hat höchste Priorität und gilt ab dem nächsten Lauf – kein Neustart nötig.": "Free text for the invoice automation: rules for how specific vendors are classified. The text goes to Claude unchanged as context, has the highest priority and applies from the next run – no restart needed.",
  "Labelident GmbH: We buy shipping labels for parcel dispatch.\n  → Always classify as Sonstige Ausgaben > Verpackungsmaterial, NOT Bürobedarf.": "Labelident GmbH: We buy shipping labels for parcel dispatch.\n  → Always classify as Sonstige Ausgaben > Verpackungsmaterial, NOT Bürobedarf.",
  // client settings
  "USt-IdNr. (für die Rechnungs-Automatisierung)": "VAT ID (for the invoice automation)", "IBANs des Mandanten (eine pro Zeile)": "Client IBANs (one per line)",
  // activity log
  "automation.run": "Invoice automation run", "automation.failed": "Invoice automation failed (pipeline)", "automation.triggered": "Invoice automation triggered", "automation.retry": "Invoice retried", "automation.vendor_rules_updated": "Vendor rules updated", "automation.zu_pruefen_discovered": "“Zu prüfen” category detected",
});
Object.assign(DE_OVERRIDES, {
  "automation.run": "Rechnungsautomatisierung ausgeführt", "automation.failed": "Rechnungsautomatisierung fehlgeschlagen (Pipeline)", "automation.triggered": "Rechnungsautomatisierung gestartet", "automation.retry": "Rechnung erneut versucht", "automation.vendor_rules_updated": "Lieferantenregeln geändert", "automation.zu_pruefen_discovered": "Kategorie „Zu prüfen“ erkannt",
});
Object.assign(EN, { "Mock-Modus: die Rechnungs-Automatisierung läuft nur gegen die echte Lexware-API": "Mock mode: the invoice automation only runs against the real Lexware API" });

// Approvals queue, Lexware data (contacts/categories), run history
Object.assign(EN, {
  "{ok} freigegeben, {failed} fehlgeschlagen": "{ok} approved, {failed} failed", "Ausgewählte freigeben ({n})": "Approve selected ({n})",
  "Lieferant angelegt – die wartenden Belege werden jetzt gebucht": "Vendor created – the waiting invoices are being booked now", "Lieferant angelegt – die Belege werden beim nächsten Lauf gebucht": "Vendor created – the invoices will be booked on the next run",
  "Kontakt aktualisiert": "Contact updated", "Nichts wartet auf eine Freigabe": "Nothing is waiting for approval", "Neue Lieferanten ({n})": "New vendors ({n})",
  "Für diese Rechnungen gibt es noch keinen Lieferanten in Lexware. Nach der Freigabe wird er angelegt und die Belege werden gebucht.": "These invoices have no vendor in Lexware yet. After approval the vendor is created and the invoices are booked.",
  "USt-IdNr.": "VAT ID", "Steuernummer": "Tax number", "Keine USt-IdNr.": "No VAT ID", "{n} Beleg(e) warten": "{n} invoice(s) waiting", "Ähnlich: {name} ({pct} %)": "Similar: {name} ({pct} %)",
  "Dokument ansehen": "View document", "Prüfen & freigeben": "Review & approve", "Kontakt-Anreicherungen ({n})": "Contact enrichments ({n})",
  "Aus gebuchten Rechnungen gelernte Angaben, die im Lexware-Kontakt fehlen oder abweichen. Nichts wird ohne Ihre Freigabe geändert.": "Details learned from booked invoices that are missing or different in the Lexware contact. Nothing changes without your approval.",
  "Manuell prüfen ({n})": "Needs manual review ({n})", "Neuen Lieferanten anlegen": "Create new vendor", "Angaben aus der Rechnung – bitte kurz prüfen, Änderungen sind möglich.": "Details read from the invoice – please check them briefly, you can edit them.",
  "Straße": "Street", "PLZ": "Postcode", "Ort": "City", "Telefon": "Phone", "Anlegen & freigeben": "Create & approve", "Abbrechen": "Cancel", "{n}× gesehen": "seen {n}×", "neu": "new", "abweichend": "differs", "Übernehmen": "Apply",
  "{n} Einträge synchronisiert": "{n} entries synced", "Kontakte": "Contacts", "Kategorien": "Categories", "Suche nach Name, USt-IdNr. oder E-Mail": "Search by name, VAT ID or email", "Suche nach Kategorie oder Gruppe": "Search by category or group", "Stand: {d}": "As of: {d}",
  "Alle Kontakte aus Lexware. Neue Lieferanten und Ergänzungen entstehen über die Freigaben.": "All contacts from Lexware. New vendors and additions come in through approvals.",
  "Die in Lexware vorhandenen Buchungskategorien. Sie werden dort gepflegt und hier nur angezeigt.": "The posting categories that exist in Lexware. They are maintained there and only shown here.",
  "Keine Kontakte gefunden": "No contacts found", "Keine Kategorien gefunden": "No categories found", "Kunde": "Customer", "Gruppe": "Group", "Aufteilbar": "Splittable", "Kontakt nötig": "Contact required", "Einnahme": "Income", "Ausgabe": "Expense",
  "{shown} von {total} angezeigt": "{shown} of {total} shown", "Lauf-Verlauf": "Run history",
  "Jeder Lauf der Rechnungsautomatisierung mit den Zahlen des Tools. „Protokoll“ zeigt die komplette Ausgabe – zum Nachvollziehen, wo ein Beleg hängen blieb.": "Every run of the invoice automation with the tool's own numbers. “Log” shows the complete output – to see where an invoice got stuck.",
  "Noch kein Lauf": "No run yet", "Zeitpunkt": "Time", "Auslöser": "Trigger", "Gebucht": "Booked", "Übersprungen": "Skipped", "Dauer": "Duration", "Manuell": "Manual", "Automatisch": "Automatic", "Erfolgreich": "Successful", "Pipeline-Fehler": "Pipeline error", "Keine Ausgabe gespeichert": "No output stored",
  "Anfrage nicht gefunden": "Request not found", "Anfrage wurde bereits entschieden": "Request was already decided", "Vorschlag nicht gefunden": "Suggestion not found", "Vorschlag wurde bereits entschieden": "Suggestion was already decided", "Keine Felder ausgewählt": "No fields selected", "Nicht gefunden": "Not found",
  "Lexware-Daten": "Lexware data", "Freigaben": "Approvals",
  "approvals.vendor.approve": "New vendor approved", "approvals.vendor.reject": "New vendor rejected", "approvals.enrichment.approve": "Contact enrichment applied", "approvals.enrichment.reject": "Contact enrichment rejected", "directory.sync.contacts": "Contacts synced", "directory.sync.categories": "Categories synced",
});
Object.assign(DE_OVERRIDES, {
  "approvals.vendor.approve": "Neuer Lieferant freigegeben", "approvals.vendor.reject": "Neuer Lieferant abgelehnt", "approvals.enrichment.approve": "Kontakt-Anreicherung übernommen", "approvals.enrichment.reject": "Kontakt-Anreicherung abgelehnt", "directory.sync.contacts": "Kontakte synchronisiert", "directory.sync.categories": "Kategorien synchronisiert",
});
Object.assign(EN, {
  "{n} Freigabe(n) warten auf Sie": "{n} approval(s) waiting for you", "{n} neue Lieferanten": "{n} new vendors", "{n} Kontakt-Anreicherungen": "{n} contact enrichments", "{n} manuell zu prüfen": "{n} to review manually", "Öffnen": "Open",
  "Einrichtung abschließen": "Finish setup", "Lexware verbinden": "Connect Lexware", "USt-IdNr. hinterlegen": "Add VAT ID", "IBANs hinterlegen": "Add IBANs", "Kategorien synchronisieren": "Sync categories", "Ersten Lauf starten": "Start the first run",
});

Object.assign(EN, {
 "Einladung erstellt": "Invitation created",
 "Neuer Link erstellt": "New link created",
 "Mandantenportal": "Client portal",
 "Der Inhaber kann hier Rückfragen beantworten, Belege hochladen und mit Ihnen schreiben. Ein Zugang entsteht nur durch Ihre Einladung.": "The owner can answer questions, upload documents and write to you here. An account only exists because you invited it.",
 "Letzte Anmeldung": "Last login",
 "Neuen Link erstellen": "Create new link",
 "Aktivieren": "Enable",
 "Inhaber einladen": "Invite owner",
 "Die E-Mail liegt im Postausgang (noch kein Mailversand eingerichtet). Einmal-Link zum Weitergeben:": "The email is in the outbox (no mail sending set up yet). One-time link to pass on:",
 "Kopiert": "Copied",
 "Kopieren": "Copy",
 "Nachrichten": "Messages",
 "{n} neu": "{n} new",
 "gesehen": "seen",
 "Nachricht an den Inhaber …": "Message to the owner …",
 "Senden": "Send",
 "Diese E-Mail-Adresse hat bereits einen Portalzugang bei einem anderen Mandanten": "This email address already has portal access for another client",
 "Pro Mandant ist in dieser Version ein Portalzugang vorgesehen": "This version allows one portal login per client",
 "Portalzugang nicht gefunden": "Portal account not found",
 "Einladung noch nicht aktiviert – bitte erneut einladen": "Invitation not activated yet – please invite again",
 "Die Passwörter stimmen nicht überein": "The passwords do not match",
 "Passwort festlegen": "Set a password",
 "Wählen Sie ein Passwort mit mindestens 10 Zeichen.": "Choose a password of at least 10 characters.",
 "Neues Passwort": "New password",
 "Passwort wiederholen": "Repeat password",
 "Speichern und anmelden": "Save and sign in",
 "Zur Anmeldung": "To sign in",
 "Passwort zurücksetzen": "Reset password",
 "Wir senden Ihnen einen Link zum Festlegen eines neuen Passworts.": "We will send you a link to set a new password.",
 "Falls ein Zugang zu dieser Adresse existiert, ist eine E-Mail unterwegs.": "If an account exists for this address, an email is on its way.",
 "Link senden": "Send link",
 "Zurück zur Anmeldung": "Back to sign in",
 "Ihre Eingabe": "Your input",
 "Belege": "Documents",
 "Verlauf": "History",
 "{n} offen": "{n} open",
 "seit {n} Tagen überfällig": "{n} days overdue",
 "heute": "today",
 "in {n} Tagen": "in {n} days",
 "Keine anstehende Frist": "No upcoming deadline",
 "Kontostand (alle Konten)": "Balance (all accounts)",
 "Verbinden Sie Ihre Bank, um hier Ihren Kontostand zu sehen.": "Connect your bank to see your balance here.",
 "Offene Forderungen / Verbindlichkeiten": "Receivables / payables outstanding",
 "{n} Kundenrechnung(en) überfällig": "{n} customer invoice(s) overdue",
 "Keine überfälligen Kundenrechnungen": "No overdue customer invoices",
 "Bankkonten": "Bank accounts",
 "{n} Buchung(en) werden noch zugeordnet – das ist normal und kein Problem.": "{n} transaction(s) are still being matched – that is normal, not a problem.",
 "Alle Bankbuchungen sind zugeordnet.": "All bank transactions are matched.",
 "verbunden": "connected",
 "nicht verbunden": "not connected",
 "Melden Sie sich mit dem Zugang an, den Ihr Buchhalter für Sie eingerichtet hat.": "Sign in with the account your bookkeeper set up for you.",
 "Passwort vergessen?": "Forgot password?",
 "Nachricht an Ihren Buchhalter …": "Message to your bookkeeper …",
 "Beleg hochgeladen: {f}": "Document uploaded: {f}",
 "Frage beantwortet: „{a}“": "Question answered: “{a}”",
 "Nachricht von Ihrem Buchhalter": "Message from your bookkeeper",
 "Nachricht gesendet": "Message sent",
 "Bank aktualisiert": "Bank updated",
 "Bericht veröffentlicht": "Report published",
 "Portalzugang aktiviert": "Portal access activated",
 "Noch nichts passiert – hier erscheint alles, was in Ihrer Buchhaltung geschieht.": "Nothing yet – everything that happens in your bookkeeping shows up here.",
 "Beleg vergrößern": "Enlarge document",
 "Beleg öffnen": "Open document",
 "Danke – Ihre Antwort ist angekommen": "Thanks – your answer was received",
 "{a} von {b} beantwortet": "{a} of {b} answered",
 "Gerade braucht nichts Ihre Eingabe": "Nothing needs you right now",
 "Wenn Ihr Buchhalter eine Frage hat, erscheint sie hier.": "If your bookkeeper has a question, it will appear here.",
 "Ihre Antwort": "Your answer",
 "Beantwortet – wartet auf Ihren Buchhalter": "Answered – waiting on your bookkeeper",
 "{f} hochgeladen": "{f} uploaded",
 "Belege hierher ziehen oder auswählen": "Drag documents here or choose them",
 "PDF, JPG oder PNG, höchstens 5 MB pro Datei": "PDF, JPG or PNG, up to 5 MB per file",
 "Foto aufnehmen": "Take a photo",
 "Noch keine Belege hochgeladen": "No documents uploaded yet",
 "Antwort des Mandanten": "Client's answer",
 "Neu vom Mandanten": "New from client",
 "Zu viele Versuche – bitte später erneut versuchen": "Too many attempts – please try again later",
 "Einladung noch nicht aktiviert – bitte den Link aus der Einladungs-E-Mail öffnen": "Invitation not activated yet – please open the link from the invitation email",
 "Dieser Zugang wurde deaktiviert – bitte Ihren Buchhalter kontaktieren": "This account has been disabled – please contact your bookkeeper",
 "Das Passwort muss mindestens 10 Zeichen lang sein": "The password must be at least 10 characters long",
 "Der Link ist abgelaufen oder ungültig – bitte beim Buchhalter einen neuen anfordern": "The link has expired or is invalid – please ask your bookkeeper for a new one",
 "Mindestens 10 Zeichen": "At least 10 characters",
 "Vatblitz: Passwort zurücksetzen": "Vatblitz: reset your password",
 "Über diesen Link können Sie ein neues Passwort festlegen (2 Stunden gültig):": "Use this link to set a new password (valid for 2 hours):",
 "Wofür war die Rechnung {nr} von {vendor} über {amount}?": "What was invoice {nr} from {vendor} for ({amount})?",
 "Was bedeutet die Beschreibung „{d}“ bei Ihren {plugin}-Buchungen?": "What does the description “{d}” mean on your {plugin} transactions?",
 "Etwas ist überfällig – Ihr Buchhalter kümmert sich darum": "Something is overdue – your bookkeeper is on it",
 "{n} Dinge brauchen Ihre Eingabe, nichts Dringendes": "{n} things need your input, nothing urgent",
 "Ihr Buchhalter arbeitet an offenen Punkten – von Ihnen wird nichts gebraucht": "Your bookkeeper is working on open items – nothing is needed from you",
 "Alles in Ordnung – gerade braucht nichts Ihre Aufmerksamkeit": "All good – nothing needs your attention right now",
 "In Bearbeitung": "Processing",
 "Verbucht": "Booked",
 "Ihre Eingabe nötig": "Needs your input",
 "Rückfrage des Buchhalters": "Question from your bookkeeper",
 "Eingeladen": "Invited",
 "Deaktiviert": "Disabled",
 "USt-Voranmeldung": "VAT pre-return",
 "Gewerbesteuer-Vorauszahlung": "Trade tax prepayment",
 "Jahreserklärung": "Annual filing",
 "Darlehensrate": "Loan payment",
 "Periodenabschluss": "Period close",
 "Übersicht": "Overview",
 "Abmelden": "Sign out",
 "Nächste Frist": "Next deadline",
 "Zuletzt aktualisiert: {d}": "Last updated: {d}",
 "Einnahmequellen": "Income sources",
 "Beleg hochgeladen": "Document uploaded",
 "portal.invited": "Owner invited to portal",
 "portal.disabled": "Portal access disabled",
 "portal.enabled": "Portal access enabled",
 "portal.exception_answered": "Owner answered a question",
 "portal.document_uploaded": "Owner uploaded a document",
 "portal.message_sent": "Message sent in portal"
});
Object.assign(DE_OVERRIDES, {"portal.invited": "Inhaber ins Portal eingeladen", "portal.disabled": "Portalzugang deaktiviert", "portal.enabled": "Portalzugang aktiviert", "portal.exception_answered": "Inhaber hat eine Frage beantwortet", "portal.document_uploaded": "Inhaber hat einen Beleg hochgeladen", "portal.message_sent": "Nachricht im Portal gesendet"});

Object.assign(EN, { "Eine Sache braucht Ihre Eingabe, nichts Dringendes": "One thing needs your input, nothing urgent" });

{ const add: Record<string, string> = {"Anhang": "Attachment", "Ausgaben": "Expenses", "Gewinn": "Profit", "Einnahmen": "Income", "Bank": "Bank", "Einnahmen pro Monat nach Quelle": "Income per month by source", "Tatsächlich gebuchte Einnahmen der letzten 12 Monate": "Actual booked income over the last 12 months", "Sobald Einnahmen gebucht sind, erscheinen sie hier.": "Once income is booked it will show up here.", "Ausgaben nach Kategorie": "Expenses by category", "Gleicher Zeitraum – Geld rein und Geld raus nebeneinander": "Same period – money in and money out side by side", "Sobald Ausgaben gebucht sind, erscheinen sie hier.": "Once expenses are booked they will show up here.", "Gewinn in diesem Jahr (bisher gebucht)": "Profit this year (booked so far)", "Woher die Einnahmen kommen": "Where your income comes from", "Anteil im Monat {m}": "Share in {m}", "{p} % getilgt": "{p} % paid off", "Ursprünglich": "Original", "Bankverbindung": "Bank connection", "{n} Konto/Konten verbunden": "{n} account(s) connected", "Noch nicht verbunden": "Not connected yet", "Nicht verbunden": "Not connected", "Das Verbinden oder Erneuern übernimmt Ihr Buchhalter – schreiben Sie ihm einfach unter „Nachrichten“.": "Your bookkeeper connects or renews the link – just write to them under “Messages”.", "Belege per E-Mail": "Documents by email", "Leiten Sie Rechnungen an diese Adresse weiter, dann landen sie automatisch bei uns.": "Forward invoices to this address and they reach us automatically.", "Der E-Mail-Eingang ist noch nicht freigeschaltet – bitte laden Sie Belege vorerst unter „Belege“ hoch.": "Email intake is not switched on yet – please upload documents under “Documents” for now.", "nächste Rate": "next payment", "Push-Nachricht": "Push notification", "Bald verfügbar": "Coming soon", "Zugang": "Access", "Weitere Personen freischalten? Schreiben Sie Ihrem Buchhalter unter „Nachrichten“ – nur die Kanzlei kann einladen.": "Need access for someone else? Message your bookkeeper under “Messages” – only the firm can invite.", "Sprache": "Language", "Datei anhängen": "Attach file", "Ihre Kontobewegungen werden automatisch Ihren Belegen zugeordnet.": "Your bank transactions are matched to your documents automatically.", "Verbindung ansehen": "View connection", "{n} Buchung(en) diesen Monat automatisch zugeordnet": "{n} transaction(s) matched automatically this month", "{n} Buchung(en) noch offen": "{n} transaction(s) still open", "„Offen“ heißt: Ihr Buchhalter ordnet sie noch zu – das ist normal und kein Problem.": "“Open” means your bookkeeper is still matching them – that is normal, not a problem.", "Verbundene Verkaufskanäle, die automatisch in Ihre Buchhaltung einfließen.": "Connected sales channels that flow into your bookkeeping automatically.", "Noch keine Einnahmequelle verbunden": "No income source connected yet", "Letzte Daten": "Latest data", "Abrechnungen erfasst": "Settlements recorded", "{n} Punkt(e) werden von Ihrem Buchhalter geprüft": "{n} item(s) are being checked by your bookkeeper", "Etwas sieht falsch aus?": "Something looks wrong?", "Aktueller Zeitraum": "Current period", "Nächste Meldung am {d}": "Next return due {d}", "Keine offene Meldung": "No open return", "Sie sind Kleinunternehmer: Sie weisen keine Umsatzsteuer aus und führen auch keine ab.": "You are a small business (Kleinunternehmer): you do not charge VAT and do not pay it over.", "Steuersätze: {a} % (Standard) und {b} % (ermäßigt).": "Tax rates: {a} % (standard) and {b} % (reduced).", "Den genauen Betrag (Zahllast oder Erstattung) berechnet Ihr Buchhalter beim Erstellen der Meldung. Eine Schätzung zeigen wir bewusst nicht, damit Sie keine falsche Zahl sehen.": "Your bookkeeper calculates the exact amount (to pay or refund) when preparing the return. We deliberately show no estimate so you never see a wrong number.", "Bisherige Meldungen": "Past returns", "Noch keine Meldungen": "No returns yet", "Fällig am {d}": "Due {d}", "gemeldet am {d}": "filed {d}", "Ihr Buchhalter erledigt die Meldungen – hier sehen Sie, was wann ansteht.": "Your bookkeeper files the returns – here you see what is due when.", "Keine Fristen hinterlegt": "No deadlines on file", "unverändert": "unchanged", "Quartal": "Quarter", "Aktuell": "Current", "{n} zurück": "{n} back", "Was sich gegenüber der Vorperiode geändert hat": "What changed compared with the previous period", "In diesem Zeitraum sind noch keine Buchungen vorhanden.": "There are no bookings in this period yet.", "Noch nicht eingeordnet (wird von Ihrem Buchhalter bearbeitet): {a}": "Not categorised yet (your bookkeeper is working on it): {a}", "Was Ihrem Unternehmen gehört": "What your business owns", "Bankguthaben": "Bank balance", "Aktueller Stand Ihrer verbundenen Konten.": "Current balance of your connected accounts.", "Offene Forderungen": "Receivables", "Was Kunden Ihnen noch schulden.": "What customers still owe you.", "Summe": "Total", "Was Ihr Unternehmen schuldet": "What your business owes", "Offene Lieferantenrechnungen": "Open supplier invoices", "Was Sie Lieferanten noch zahlen müssen.": "What you still have to pay suppliers.", "Restschuld Ihrer laufenden Darlehen.": "Remaining balance of your running loans.", "Eigenkapital (Unterschied)": "Equity (the difference)", "Was nach Abzug aller Schulden übrig bleibt. Anlagevermögen ist hier noch nicht enthalten.": "What is left after all debts. Fixed assets are not included here yet.", "Als PDF speichern": "Save as PDF", "Gewinn & Verlust (BWA)": "Profit & loss (BWA)", "Bilanz": "Balance sheet", "Berichte": "Reports", "Fristen": "Deadlines", "Umsatzsteuer": "VAT", "Einstellungen": "Settings", "Ergebnis": "Result", "Monat": "Month", "Jahr": "Year", "Darlehen": "Loans", "Restschuld": "Remaining balance", "Verbunden": "Connected", "Anstehend": "Upcoming", "Erledigt": "Done", "Überfällig": "Overdue", "Gemeldet": "Filed", "Direkt (Lexware)": "Direct (Lexware)", "Ihr Meldezeitraum ist noch nicht hinterlegt.": "Your filing period is not on file yet.", "Umsatzerlöse": "Sales revenue", "Materialaufwand": "Cost of materials", "Personalaufwand": "Staff costs", "Raumkosten": "Premises costs", "Werbe- und Reisekosten": "Advertising & travel", "Sonstige Kosten": "Other costs", "Privat": "Private", "Was Ihre Kunden Ihnen gezahlt haben bzw. noch zahlen – ohne Umsatzsteuer.": "What your customers paid you or still owe – excluding VAT.", "Was Sie für Waren und Material eingekauft haben.": "What you bought in goods and materials.", "Löhne, Gehälter und Nebenkosten für Mitarbeiter.": "Wages, salaries and related costs for staff.", "Miete und Nebenkosten für Büro, Laden oder Lager.": "Rent and running costs for office, shop or warehouse.", "Werbung, Marketing und Geschäftsreisen.": "Advertising, marketing and business travel.", "Alles Übrige, z. B. Bürobedarf, Versicherungen, Gebühren.": "Everything else, e.g. office supplies, insurance, fees.", "Privatentnahmen – zählen nicht als Geschäftskosten.": "Private withdrawals – not a business cost.", "Durchlaufender Posten: Sie führen ihn an das Finanzamt ab bzw. holen ihn zurück.": "A pass-through item: you pay it to the tax office or get it back.", "Meldung der Umsatzsteuer an das Finanzamt. Siehe „Umsatzsteuer“.": "Reporting VAT to the tax office. See “VAT”.", "Vorauszahlung der Gewerbesteuer an die Gemeinde.": "Trade tax prepayment to the municipality.", "Jährliche Steuererklärung – baut auf dem Jahresbericht auf.": "Annual tax return – builds on the yearly report.", "Fällige Rate Ihres Darlehens.": "Due instalment of your loan.", "Ihr Buchhalter schließt die Periode ab – danach sind Zahlen im Bericht endgültig.": "Your bookkeeper closes the period – afterwards the report figures are final.", "Sie melden die Umsatzsteuer monatlich.": "You file VAT monthly.", "Sie melden die Umsatzsteuer vierteljährlich.": "You file VAT quarterly.", "Sie melden die Umsatzsteuer einmal im Jahr.": "You file VAT once a year."}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

Object.assign(EN, {"Auf Ihrer {plugin}-Abrechnung steht eine neue Position „{d}“. Können Sie uns kurz sagen, worum es sich dabei handelt?": "Your {plugin} settlement includes a new item “{d}”. Could you tell us briefly what it is?", "ohne Nummer": "without a number", "einem unbekannten Lieferanten": "an unknown supplier", "Anmelde-Link zurücksetzen": "Reset sign-in link"});

{ const add: Record<string, string> = {"Buchung(en) diesen Monat automatisch zugeordnet": "transaction(s) matched automatically this month", "Buchung(en) noch offen": "transaction(s) still open", "Heute": "Today", "Ihre Zahlen": "Your numbers", "Ihre Unterlagen": "Your documents", "Ihr Unternehmen": "Your business", "Hauptnavigation": "Main navigation", "Zum Inhalt springen": "Skip to content", "neu": "new", "Mehr": "More", "Schließen": "Close", "Eine Frage beantworten": "Answer one question", "{n} Fragen beantworten": "Answer {n} questions", "Kunden schulden Ihnen": "Customers owe you", "Sie schulden Lieferanten": "You owe suppliers", "Auf Ihrem Konto": "In your account", "Einnahmen und Ausgaben": "Money in and money out", "Tatsächlich gebuchte Zahlen der letzten 12 Monate": "Actual booked figures for the last 12 months", "Einnahmen pro Monat": "Income per month", "Noch keine Einnahmen gebucht": "No income booked yet", "Noch keine Daten": "No data yet", "Als Tabelle anzeigen": "Show as table", "Diagramm anzeigen": "Show chart", "Kategorie": "Category", "Betrag": "Amount", "Einnahmen der letzten 12 Monate, insgesamt {a}": "Income over the last 12 months, {a} in total", "Ausgaben nach Kategorie, insgesamt {a}": "Expenses by category, {a} in total", "Gewinn pro Monat, letzte 12 Monate": "Profit per month, last 12 months"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {"Zeitraum": "Period", "Wie weit zurück": "How far back", "gesendet": "sent"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {"Noch keine Bank verbunden": "No bank connected yet"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {
  "B2B-Verkauf (Käufer-USt-IdNr. vorhanden) – vom OSS ausgeschlossen, über ZM/EC Sales List zu melden": "B2B sale (buyer VAT ID present) – excluded from OSS, report via ZM/EC Sales List",
  "Lieferland {c} liegt außerhalb des aktuellen EU/OSS-Geltungsbereichs (z. B. UK, Nicht-EU)": "Destination country {c} is outside the current EU/OSS scope (e.g. UK, non-EU)",
  "Lieferland unbekannt – Klassifizierung nicht möglich": "Destination country unknown – cannot classify",
  "Versandland (Lagerstandort) unbekannt – noch nicht hinterlegt und keine FBA-Bestandsdaten für diesen Zeitraum verfügbar": "Ship-from (warehouse) country unknown – not yet declared and no FBA inventory data available for this period",
  "Inlandsverkauf in {c}, aber keine inländische/lokale USt-Registrierung für dieses Land hinterlegt": "Domestic sale in {c}, but no domestic/local VAT registration on file for that country",
  "Verkäufer hat eine lokale Registrierung in {c} (Pan-EU) – über die lokale Erklärung zu melden, nicht über OSS": "Seller holds a local registration in {c} (Pan-EU) – report via that local return, not OSS",
  "Grenzüberschreitender Verkauf {from} → {to} ohne aktive OSS- oder lokale Registrierung – wahrscheinliche Compliance-Lücke, vor Meldung zu prüfen": "Cross-border sale {from} → {to} with no active OSS or local registration on file – likely compliance gap, needs review before filing",
  "Amazon meldet FBA-Lagerbestand in {c}, aber keine inländische/lokale USt-Registrierung für dieses Land hinterlegt – wahrscheinliche Compliance-Lücke": "Amazon reports FBA stock held in {c}, but no domestic/local VAT registration on file for that country – likely compliance gap",
  "Inland": "Domestic", "OSS-pflichtig": "OSS-reportable", "Lokale Meldung nötig": "Local filing required", "Marktplatz hat USt. abgeführt": "VAT collected by marketplace", "B2B (ausgeschlossen)": "B2B (excluded)", "Nicht klassifiziert": "Unclassified",
  "OSS-Bericht": "OSS report", "OSS-Prüfung": "OSS review", "Klassifizierung": "Classification", "Land des Verbrauchs": "Country of consumption", "USt.-Satz": "VAT rate",
  "Konform": "Clean", "Zu prüfen": "Needs review", "Bericht erstellen": "Generate report", "Entwurf": "Draft", "Final": "Final",
  "VAT-Registrierungslücke": "VAT registration gap", "{n} Zeile(n) noch nicht klassifiziert": "{n} line(s) not yet classified",
  "Alle Zeilen sind klassifiziert – Bericht kann erstellt werden": "All lines are classified – report can be generated",
  "Erst alle offenen Klassifizierungen lösen, bevor der OSS-Bericht erstellt wird": "Resolve all open classifications before generating the OSS report",
}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {"Ihre hochgeladenen Belege": "Your uploaded documents"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {
  "USt-Registrierungen": "VAT registrations", "Noch keine Registrierung hinterlegt": "No registration on file yet",
  "Land": "Country", "Typ": "Type", "USt-IdNr.": "VAT ID", "USt-IdNr. (optional)": "VAT ID (optional)",
  "Gültig ab": "Valid from", "Gültig bis": "Valid to", "Gültig bis (optional)": "Valid to (optional)",
  "von Amazon erkannt": "Detected by Amazon", "hinterlegt": "On file", "Neue Registrierung hinzufügen": "Add new registration",
  "Nur Admin kann VAT-Registrierungen ändern": "Only admins can change VAT registrations", "Registrierung speichern": "Save registration",
  "Inland (Sitzland)": "Domestic (home country)", "OSS (Union-Verfahren)": "OSS (Union scheme)", "IOSS (Import)": "IOSS (import)", "Lokal (FBA-Lager)": "Local (FBA warehouse)",
  "Beschreibung": "Description", "Hinweis": "Note", "manuell/Tabelle": "manual/table", "OSS-Bericht erstellt": "OSS report generated",
  "OSS-Bericht erstellen": "Generate OSS report", "Jahr": "Year", "Status": "Status", "Erstellt am": "Generated on", "Länder": "Countries",
  "Noch kein OSS-Bericht erstellt": "No OSS report generated yet",
}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {
  "FBA-Lagerbestand konnte nicht automatisch geprüft werden (Live-Abruf noch nicht angebunden) – Compliance-Prüfung basiert aktuell nur auf hinterlegten Registrierungen": "FBA stock could not be checked automatically (live fetch not wired yet) – compliance check currently relies only on registrations on file",
}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {"überfällig": "overdue"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

{ const add: Record<string, string> = {"Geld rein, Geld raus": "Money in, money out", "Tatsächlich gebuchte Zahlen pro Monat": "Actual booked figures per month", "Einnahmen nach Quelle": "Income by source", "{n} Monate": "{n} months", "diesen Monat": "this month", "getilgt": "paid off", "Live": "Live"}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

// Per-plugin app pages (Amazon Deutschland / Amazon US dashboards)
{ const add: Record<string, string> = {
  "Amazon führt die US-Sales-Tax als „Marketplace Facilitator“ direkt an die einzelnen Bundesstaaten ab – hierfür ist keine eigene Meldung durch den Mandanten nötig. Der folgende Betrag dient nur der Information.": "Amazon remits US sales tax directly to each state as \"marketplace facilitator\" – no separate filing is needed from the client for this. The figure below is informational only.",
  "Erstattungen gesamt": "Total refunds", "Für dieses Plugin ist noch keine eigene Ansicht hinterlegt": "No dedicated view is set up for this plugin yet",
  "Gebühren gesamt": "Total fees", "Marktplatzgebühren": "Marketplace fees", "Netto gesamt": "Total net",
  "Noch keine Daten vorhanden": "No data yet", "Noch keine OSS-pflichtigen Umsätze erkannt": "No OSS-reportable sales detected yet",
  "OSS-Matrix – Quartal × Land × Satz (laufende Vorschau)": "OSS matrix – quarter × country × rate (live preview)",
  "Plugin-Verbindung nicht gefunden": "Plugin connection not found", "Sonstiges": "Other", "USt.": "VAT",
  "Umsatz gesamt (bis heute)": "Total revenue (to date)", "Umsatz nach Land / Satz / Klassifizierung": "Revenue by country / rate / classification",
  "Umsatzentwicklung": "Revenue trend", "Verbunden seit {d}": "Connected since {d}", "Versandeinnahmen": "Shipping income",
  "Von Amazon abgeführte Sales Tax (gesamt)": "Sales tax remitted by Amazon (total)", "Zeilen": "Rows", "aktuell": "current",
  "Monatlich": "Monthly", "Quartalsweise": "Quarterly", "Jährlich": "Annual", "Zeitraum": "Period", "Netto": "Net", "Quartal": "Quarter",
  "OSS-Quartalsübersicht": "OSS quarterly summary", "Quartal {q}": "Quarter {q}", "Noch keine Quartalsdaten für {y}": "No quarterly data for {y} yet",
}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }

// Per-client Claude API key + usage, and delivery plugins (Lieferando/Wolt/Uber Eats)
{ const add: Record<string, string> = {
  "Claude API": "Claude API", "amazon": "amazon",
  "Claude-API-Key": "Claude API key", "Claude-API-Key gespeichert": "Claude API key saved",
  "Jeder Mandant bekommt seinen eigenen Claude-API-Key – darüber laufen alle KI-Aufrufe für diesen Mandanten (Beleg-Auslesen, PDF-Abrechnungen bei Lieferando/Wolt/Uber Eats). Ohne eigenen Key funktionieren diese Funktionen für diesen Mandanten nicht; es gibt keinen automatischen Rückgriff auf einen gemeinsamen Key.":
    "Every client gets their own Claude API key – every AI call for this client (document extraction, Lieferando/Wolt/Uber Eats PDF settlements) runs through it. Without their own key, these features don't work for this client; there is no automatic fallback to a shared key.",
  "Key hinterlegt": "Key on file", "Key entfernt": "Key removed", "Key ersetzen": "Replace key", "Entfernen": "Remove",
  "Key wirklich entfernen? Uploads und die Rechnungs-Automatisierung für diesen Mandanten funktionieren danach nicht mehr, bis ein neuer Key hinterlegt wird.":
    "Really remove the key? Uploads and invoice automation for this client will stop working until a new key is added.",
  "Noch kein Key hinterlegt – Uploads und die Automatisierung sind für diesen Mandanten blockiert.": "No key on file yet – uploads and automation are blocked for this client.",
  "API-Key (sk-ant-...)": "API key (sk-ant-...)", "Key-ID (apikey_..., aus der Anthropic Console)": "Key ID (apikey_..., from the Anthropic Console)",
  "Beides finden Sie in der Anthropic Console unter API Keys: der Key selbst beim Erstellen (nur einmal sichtbar), die Key-ID dauerhaft in der Liste.":
    "Find both in the Anthropic Console under API Keys: the key itself only once, at creation; the key ID permanently in the list.",
  "Nur Admin kann den Key ändern": "Only an admin can change the key",
  "Token-Nutzung (letzte 24 Std.)": "Token usage (last 24 hrs)", "Erst einen Key hinterlegen, um die Nutzung zu sehen": "Add a key first to see usage",
  "ANTHROPIC_ADMIN_API_KEY ist firmweit nicht konfiguriert – ohne einen Admin-API-Key der Organisation kann die echte Nutzung nicht von Anthropic abgerufen werden.":
    "ANTHROPIC_ADMIN_API_KEY is not configured firm-wide – without an organization admin API key, real usage can't be retrieved from Anthropic.",
  "Anfragen": "Requests", "Input-Tokens": "Input tokens", "Output-Tokens": "Output tokens", "Tokens gesamt": "Total tokens",
  "Direkt aus der Anthropic Usage & Cost Analytics API, gefiltert auf diesen Mandanten.": "Straight from Anthropic's own Usage & Cost Analytics API, filtered to this client.",
  "Aktualisieren": "Refresh",
  "Dieses Plugin ist nicht verbunden": "This plugin is not connected",
  "Hochgeladen – Summe weicht vom Auszahlungsbetrag ab, siehe Ausnahmen": "Uploaded – total doesn't match the payout amount, see exceptions",
  "Abrechnung {id} eingelesen: {n}": "Settlement {id} read: {n}",
  "Einnahmen gesamt": "Total income", "Ausgaben gesamt (Gebühren)": "Total expenses (fees)",
  "Trinkgelder (durchlaufend)": "Tips (pass-through)", "An Bankkonto übertragen (netto)": "Transferred to bank account (net)",
  "Abrechnung hochladen": "Upload settlement", "PDF hierher ziehen oder auswählen": "Drag a PDF here or choose a file",
  "Bis zu 3 PDFs eines Zeitraums (z. B. Rechnung, Auszahlungsbericht, Verkaufsbericht)": "Up to 3 PDFs for one period (e.g. invoice, payout report, sales report)",
  "Eine PDF-Datei pro Abrechnungszeitraum": "One PDF file per settlement period", "Datei(en) auswählen": "Choose file(s)",
  "Abrechnungen je Zeitraum": "Settlements by period", "Noch keine Abrechnung hochgeladen": "No settlement uploaded yet",
  "Trinkgeld": "Tip", "Netto an Bank": "Net to bank", "An Bank abgeglichen": "Matched to bank",
  "Jede Zeile ist das {label}-Wallet dieses Zeitraums: Einnahmen minus Ausgaben = Betrag, der auf das Bankkonto übertragen wurde. Trinkgeld steht separat, da es treuhänderisch für das Personal vereinnahmt wird.":
    "Each row is this period's {label} wallet: income minus expenses = the amount transferred to the bank account. Tips are shown separately, since they're held in trust for staff.",
  "Alle Abrechnungen prüfen & mit Bankkonto abgleichen →": "Review all settlements & match to bank account →",
  "CSV exportieren (offen)": "Export CSV (open)", "CSV exportieren (alle)": "Export CSV (all)",
  "Lädt den wöchentlichen Lieferando-Abrechnungsbericht (\"TAKEAWAY EXPORT - WK NN.pdf\") hoch. Wird über die Anthropic-API ausgelesen.":
    "Uploads the weekly Lieferando settlement report (\"TAKEAWAY EXPORT - WK NN.pdf\"). Read via the Anthropic API.",
  "Lädt bis zu 3 Wolt-Dokumente für denselben Abrechnungszeitraum hoch (Rechnung, Auszahlungsbericht, Verkaufsbericht — je nachdem, was vorliegt). Wird gemeinsam über die Anthropic-API ausgelesen.":
    "Uploads up to 3 Wolt documents for the same settlement period (invoice, payout report, sales report — whichever you have). Read together via the Anthropic API.",
  "Lädt den wöchentlichen Uber-Eats-Zahlungsübersicht-Bericht hoch. Wird über die Anthropic-API ausgelesen.":
    "Uploads the weekly Uber Eats payment summary report. Read via the Anthropic API.",
  "{n} Abrechnungszeiträume erkannt und eingelesen ({m} Zeitraum/Zeiträume bereits vorhanden)":
    "{n} settlement period(s) detected and read ({m} period(s) already on file)",
  "Alle erkannten Zeiträume ({n}) wurden bereits hochgeladen": "All detected periods ({n}) were already uploaded",
  "{n} Zeitraum/Zeiträume: Summe weicht vom Auszahlungsbetrag ab, siehe Ausnahmen": "{n} period(s): total doesn't match the payout amount, see exceptions",
  "Beleg": "Document",
  "Umsatz- & USt-Übersicht": "Revenue & VAT overview",
  "Netto pro Monat": "Net per month",
  "SKR03": "SKR03",
  "SKR04": "SKR04",
  "Anpassungen gesamt": "Total adjustments",
  "Datei(en) werden hochgeladen…": "Uploading file(s)…",
  "Wird mit KI ausgelesen…": "Reading with AI…",
  "Summen werden geprüft…": "Checking totals…",
  "Wird gespeichert…": "Saving…",
  "Beleg angehängt": "Document attached",
  "Beleg nachträglich anhängen": "Attach a document afterwards",
  "Anhängen": "Attach",
  "Abrechnung bearbeiten": "Edit settlement",
  "Einklappen": "Collapse",
  "Navigation einblenden": "Show navigation",
  "Navigation ausblenden": "Hide navigation",
  "Alle Dokumente": "All documents",
  "Rechnung": "Invoice",
  "Noch keine Dokumente vorhanden": "No documents yet",
  "Suche nach Lieferant, Plugin oder Dateiname": "Search by vendor, plugin or file name",
  "Anpassungen": "Adjustments",
  "Verlauf über Zeit": "Trend over time",
  "Abrechnung aktualisiert": "Settlement updated",
  "Beträge stammen aus der KI-Auslesung dieser Abrechnung - korrigieren Sie hier, falls eine Zahl falsch gelesen wurde, statt die Abrechnung zu löschen und neu hochzuladen.":
    "Amounts come from this settlement's AI reading - correct them here if a figure was misread, instead of deleting the settlement and re-uploading.",
  "Gesamtbetrag (Auszahlung)": "Total amount (payout)",
  "Summe der Zeilen: {s} · Differenz zum Gesamtbetrag: {d}": "Sum of lines: {s} · Difference from total: {d}",
}; for (const [k, v] of Object.entries(add)) if (!(k in EN)) EN[k] = v; }
