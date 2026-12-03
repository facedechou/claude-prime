-- Journal des modifications faites dans l'espace d'édition (protégé par Cloudflare Access).
-- L'e-mail de la personne est enregistré mais jamais renvoyé par l'API.
CREATE TABLE journal_edition (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  commentaire_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('modification', 'suppression')),
  email TEXT NOT NULL,
  fait_le INTEGER NOT NULL -- horodatage en millisecondes (UTC)
);

CREATE INDEX idx_journal_edition_fait_le ON journal_edition (fait_le);
