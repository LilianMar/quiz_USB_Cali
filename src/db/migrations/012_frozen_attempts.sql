-- Congelacion de un intento por pantalla dividida (ARQUITECTURA_V2.md 2.5).
--
-- Las senales actuales (window_blur, visibility_hidden, fullscreen_exit) miran
-- si el navegador perdio el FOCO. En la pantalla dividida de Android no lo
-- pierde: las dos aplicaciones estan visibles a la vez. La deteccion nueva mira
-- la GEOMETRIA del viewport, y cuando confirma una reduccion sostenida congela
-- el intento hasta que la docente lo libere.
--
-- POR QUE `frozen_seconds` Y NO SOLO `frozen_at`
--
-- Al liberar hay que devolverle al estudiante el tiempo que estuvo detenido. Se
-- hace corriendo `deadline_at` hacia adelante, pero ademas se acumula aqui el
-- total: si un intento se congela dos veces, `deadline_at` ya no permite saber
-- cuanto se penalizo en total, y esa cifra es justo la que hay que poder
-- explicar si el estudiante reclama.
--
-- Si la deteccion se equivoca —y alguna vez lo hara— el estudiante NO puede
-- perder tiempo de examen por algo que no hizo. Sin la pausa del reloj, cada
-- falso positivo se convierte en una reclamacion de nota justificada.

ALTER TABLE attempts ADD COLUMN frozen_at       TEXT;
ALTER TABLE attempts ADD COLUMN frozen_reason   TEXT;
ALTER TABLE attempts ADD COLUMN frozen_evidence TEXT;
ALTER TABLE attempts ADD COLUMN frozen_seconds  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE attempts ADD COLUMN freeze_count    INTEGER NOT NULL DEFAULT 0;

-- El monitor consulta "quien esta congelado ahora" en cada refresco.
CREATE INDEX idx_attempts_frozen ON attempts(assessment_id) WHERE frozen_at IS NOT NULL;
