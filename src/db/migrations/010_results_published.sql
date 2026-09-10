-- Separa "cerrar evaluacion" de "publicar resultados" (piloto §D2).
--
-- Antes, cerrar la evaluacion (status='closed') publicaba los resultados
-- automaticamente cuando show_feedback='after_close'. Ahora el docente
-- tiene un paso separado: cerrar primero, publicar cuando lo decida.
--
-- results_published_at = NULL  -> resultados ocultos aunque este cerrada
-- results_published_at = fecha -> resultados visibles a partir de esa fecha

ALTER TABLE assessments ADD COLUMN results_published_at TEXT DEFAULT NULL;
