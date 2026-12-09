import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Assignee } from '../types';
import { linkMentions, mentionIdFromHref } from '../utils/mentions';
import { personProfileUrl } from '../utils/ct';
import { Avatar } from './Avatar';
import { isWebUrl, markdownUrlTransform } from '../utils/links';

/**
 * Kommentartext als Markdown. Erwähnte Personen („@Name“) erscheinen als Link
 * aufs ChurchTools-Profil, mit kleiner Personenkarte beim Darüberfahren.
 */
export function CommentMarkdown({ body, mentions }: { body: string; mentions?: Assignee[] }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      urlTransform={markdownUrlTransform}
      components={{
        a: ({ href, children }) => {
          const id = mentionIdFromHref(href);
          const person = id != null ? mentions?.find(m => m.id === id) : undefined;
          if (!person) {
            return (
              <a href={href} {...(isWebUrl(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                {children}
              </a>
            );
          }
          const name = `${person.firstName} ${person.lastName}`.trim();
          return (
            <span className="mention">
              <a
                className="mention-link"
                href={personProfileUrl(person.id)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${name} – Profil in ChurchTools öffnen`}
              >
                {children}
              </a>
              <span className="mention-card" role="tooltip">
                <Avatar person={person} />
                <span className="mention-card-text">
                  <strong>{name}</strong>
                  <small>Klicken öffnet das Profil in ChurchTools</small>
                </span>
              </span>
            </span>
          );
        },
      }}
    >
      {linkMentions(body, mentions)}
    </ReactMarkdown>
  );
}
