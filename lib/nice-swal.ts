/**
 * The pages written with SweetAlert keep their calls (`Swal.fire({ title, text, showCancelButton … })`)
 * but the pop-up is ours: same emerald dialog as everywhere else, no third-party box.
 */
import { askConfirm, notifyAsync } from "@/components/nice-dialogs"

type Options = { title?: string; text?: string; html?: string; showCancelButton?: boolean; [k: string]: any }

const plain = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()

const Swal = {
  async fire(o: Options): Promise<{ isConfirmed: boolean }> {
    const body = o.text || (o.html ? plain(o.html) : "")
    const title = (o.title || "").trim()
    const message = title && body ? (/[?!]$/.test(title) ? `${title} ${body}` : `${title.replace(/[ .:]+$/, "")} : ${body}`) : title || body
    if (o.showCancelButton) return { isConfirmed: await askConfirm(message) }
    await notifyAsync(message)
    return { isConfirmed: true }
  },
}
export default Swal
