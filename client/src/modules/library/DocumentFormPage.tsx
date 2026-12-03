import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { FileUp, Trash2 } from 'lucide-react';
import { useToast } from '../../components/Toast';
import { Alert, Button, Card, ConfirmDialog, LoadError, Loading, PageHeader, TextArea, TextField, ui } from '../../components/ui';
import { ApiError } from '../../lib/api';
import { useForm } from '../../lib/useForm';
import { useQuery } from '../../lib/useQuery';
import {
  DOCUMENT_CATEGORY_LABEL,
  FILE_TYPES,
  formatSize,
  libraryApi,
  MAX_FILE_BYTES,
  type DocumentCategory,
} from './api';
import s from './library.module.css';

const empty = { title: '', description: '', category: '' as DocumentCategory | '', url: '' };

/** Añadir o editar un documento de la biblioteca: enlace, fichero (PDF o imagen) o ambos. */
export function DocumentFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const form = useForm(empty);
  const existing = useQuery(() => (id ? libraryApi.get(id) : Promise.resolve(null)), [id]);
  const [file, setFile] = useState<File | null>(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    form.setValues({ title: d.title, description: d.description, category: d.category, url: d.url ?? '' });
  }, [existing.data]);

  const pick = (f: File | undefined) => {
    setFileError(null);
    if (!f) return;
    if (!FILE_TYPES.includes(f.type)) return setFileError('Tiene que ser PDF, JPG, PNG o WebP.');
    if (f.size > MAX_FILE_BYTES) return setFileError(`Máximo ${formatSize(MAX_FILE_BYTES)}.`);
    setFile(f);
    setRemoveFile(false);
  };

  const onSubmit = form.submit(async (v) => {
    if (!v.category) {
      throw new ApiError(400, 'validation', 'Revisa los campos marcados.', { category: 'Elige una categoría.' });
    }
    const input = { title: v.title, description: v.description, category: v.category, url: v.url || null };
    const saved = id ? await libraryApi.update(id, input) : await libraryApi.create(input);
    if (file) await libraryApi.uploadFile(saved.id, file, file.name);
    else if (removeFile) await libraryApi.deleteFile(saved.id);
    toast({ message: editing ? 'Cambios guardados.' : 'Documento añadido.' });
    navigate('/biblioteca', { replace: true });
  });

  const remove = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await libraryApi.remove(id);
      toast({ message: 'Documento borrado.' });
      navigate('/biblioteca', { replace: true });
    } catch (e) {
      toast({ tone: 'error', message: e instanceof ApiError ? e.message : 'Algo ha fallado.' });
      setBusy(false);
    }
  };

  const back = { to: '/biblioteca', label: 'Biblioteca' };
  const title = editing ? 'Editar documento' : 'Añadir a la biblioteca';
  if (editing && existing.loading) return <Loading />;
  if (existing.error) {
    return (
      <>
        <PageHeader title={title} back={back} />
        <LoadError message={existing.error.message} onRetry={existing.reload} />
      </>
    );
  }
  const current = existing.data?.file && !removeFile ? existing.data.file : null;
  const fieldErrors = form.error ? Object.keys(form.error.fields).length : 0;

  return (
    <div className={ui.stack}>
      <PageHeader title={title} back={back} />
      <Card>
        <form className={ui.stack} onSubmit={onSubmit} noValidate>
          {form.error && <Alert tone="error">{fieldErrors ? 'Revisa los campos marcados en rojo.' : form.error.message}</Alert>}
          <TextField label="Título" {...form.field('title')} />
          <label className={ui.stack}>
            <strong>Tipo</strong>
            <select
              className={`${ui.input} ${form.error?.fields.category ? ui.inputInvalid : ''}`}
              value={form.values.category}
              onChange={(e) => form.set('category', e.target.value as DocumentCategory)}
            >
              <option value="">Elige un tipo…</option>
              {Object.entries(DOCUMENT_CATEGORY_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {form.error?.fields.category && <p className={ui.fieldError}>{form.error.fields.category}</p>}
          <TextArea label="Descripción" optional {...form.field('description')} />
          <TextField
            label="Enlace"
            optional
            inputMode="url"
            placeholder="https://"
            hint="Una web, un vídeo o un documento compartido."
            {...form.field('url')}
          />

          <h2>Fichero</h2>
          {file ? (
            <p>
              Nuevo: <strong>{file.name}</strong> ({formatSize(file.size)})
            </p>
          ) : current ? (
            <p>
              Actual: <strong>{current.name}</strong> ({formatSize(current.size)})
            </p>
          ) : (
            <p className={ui.muted}>Sin fichero. Puedes subir un PDF o una imagen (máximo {formatSize(MAX_FILE_BYTES)}).</p>
          )}
          <div className={ui.row}>
            <label className={`${s.fileLabel} ${ui.button} ${ui.secondary}`}>
              <FileUp size={20} aria-hidden />
              {file || current ? 'Cambiar fichero' : 'Elegir fichero'}
              <input type="file" accept={FILE_TYPES.join(',')} onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {(file || current) && (
              <Button
                variant="ghost"
                icon={<Trash2 size={20} aria-hidden />}
                onClick={() => {
                  setFile(null);
                  setRemoveFile(true);
                }}
              >
                Quitar fichero
              </Button>
            )}
          </div>
          {fileError && <Alert tone="error">{fileError}</Alert>}

          <Button type="submit" size="large" block loading={form.submitting}>
            {editing ? 'Guardar cambios' : 'Añadir'}
          </Button>
        </form>
      </Card>
      {editing && (
        <Button variant="danger" icon={<Trash2 size={20} aria-hidden />} onClick={() => setConfirm(true)}>
          Borrar documento
        </Button>
      )}
      <ConfirmDialog
        open={confirm}
        title="¿Borrar este documento?"
        confirmLabel="Sí, borrar"
        danger
        loading={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      >
        <p>Se borra también su fichero. No se puede deshacer.</p>
      </ConfirmDialog>
    </div>
  );
}
