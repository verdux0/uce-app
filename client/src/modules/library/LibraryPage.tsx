import { useState } from 'react';
import { BookOpen, Download, ExternalLink, FileText, Image, Pencil, Plus, Search } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { ButtonLink, Card, EmptyState, LoadError, Loading, PageHeader, TextField, ToggleChip, ui } from '../../components/ui';
import { useQuery } from '../../lib/useQuery';
import { DOCUMENT_CATEGORY_LABEL, formatSize, libraryApi, type DocumentCategory, type LibraryDocument } from './api';
import s from './library.module.css';

const ORDER = Object.keys(DOCUMENT_CATEGORY_LABEL) as DocumentCategory[];
const normalize = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Biblioteca: publicaciones, carteles, modelos, material gráfico y formación. La gestiona documents.manage. */
export function LibraryPage() {
  const { can } = useAuth();
  const manage = can('documents.manage');
  const q = useQuery(() => libraryApi.list(), []);
  const [text, setText] = useState('');
  const [category, setCategory] = useState<DocumentCategory | null>(null);

  const term = normalize(text.trim());
  const docs = (q.data ?? []).filter(
    (d) =>
      (!category || d.category === category) &&
      (!term || normalize(`${d.title} ${d.description}`).includes(term)),
  );
  const present = ORDER.filter((c) => q.data?.some((d) => d.category === c));

  return (
    <div className={s.page}>
      <PageHeader
        title="Biblioteca"
        actions={
          manage && (
            <ButtonLink to="/biblioteca/nuevo" icon={<Plus size={20} aria-hidden />}>
              Añadir
            </ButtonLink>
          )
        }
      />
      {q.loading && !q.data ? (
        <Loading />
      ) : q.error ? (
        <LoadError message={q.error.message} onRetry={q.reload} />
      ) : !q.data?.length ? (
        <EmptyState icon={<BookOpen size={40} aria-hidden />} title="La biblioteca está vacía.">
          {manage && <p>Pulsa «Añadir» para subir el primer documento o enlace.</p>}
        </EmptyState>
      ) : (
        <>
          <div className={ui.stack}>
            <div role="search">
              <TextField
                label="Buscar"
                optional
                type="search"
                placeholder="Título o descripción"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <div className={ui.row} role="group" aria-label="Filtrar por tipo">
              <ToggleChip pressed={category === null} onChange={() => setCategory(null)}>
                Todo
              </ToggleChip>
              {present.map((c) => (
                <ToggleChip key={c} pressed={category === c} onChange={(on) => setCategory(on ? c : null)}>
                  {DOCUMENT_CATEGORY_LABEL[c]}
                </ToggleChip>
              ))}
            </div>
          </div>
          {docs.length === 0 ? (
            <EmptyState icon={<Search size={36} aria-hidden />} title="No hay nada que coincida." />
          ) : (
            ORDER.filter((c) => docs.some((d) => d.category === c)).map((c) => (
              <section key={c} className={s.group} aria-labelledby={`lib-${c}`}>
                <h2 id={`lib-${c}`}>{DOCUMENT_CATEGORY_LABEL[c]}</h2>
                <ul className={ui.list}>
                  {docs
                    .filter((d) => d.category === c)
                    .map((d) => (
                      <li key={d.id}>
                        <DocumentCard doc={d} manage={manage} />
                      </li>
                    ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}

function DocumentCard({ doc: d, manage }: { doc: LibraryDocument; manage: boolean }) {
  const isImage = d.file?.contentType.startsWith('image/');
  const Icon = isImage ? Image : FileText;
  return (
    <Card className={s.doc}>
      <div className={s.docTop}>
        <Icon size={24} aria-hidden />
        <h3>{d.title}</h3>
      </div>
      {d.description && <p className={s.description}>{d.description}</p>}
      <div className={s.actions}>
        {d.file && (
          <a className={`${ui.button} ${ui.primary}`} href={d.file.url} download={d.file.name} target="_blank" rel="noreferrer">
            <Download size={20} aria-hidden /> Descargar
            <span>
              ({d.file.contentType === 'application/pdf' ? 'PDF' : 'imagen'}, {formatSize(d.file.size)})
            </span>
          </a>
        )}
        {d.url && (
          <a className={`${ui.button} ${ui.secondary}`} href={d.url} target="_blank" rel="noreferrer">
            <ExternalLink size={20} aria-hidden /> Abrir enlace
            <span className="visually-hidden">(se abre fuera de la app)</span>
          </a>
        )}
        {!d.file && !d.url && <span className={ui.muted}>Todavía sin archivo.</span>}
        {manage && (
          <ButtonLink to={`/biblioteca/${d.id}/editar`} variant="ghost" icon={<Pencil size={20} aria-hidden />}>
            Editar
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}
