import { useId, type InputHTMLAttributes } from 'react'
import { useProjects } from '@/lib/queries'

export function ProjectPicker(props: InputHTMLAttributes<HTMLInputElement>) {
  const list = useId()
  const projects = useProjects({ page_size: 100 })
  return <>
    <input {...props} list={list} maxLength={200} autoComplete="off" />
    <datalist id={list}>
      {projects.data?.items.map((item) => <option key={item.project} value={item.project} />)}
    </datalist>
  </>
}
