import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Brand } from '../components/AppShell';
import { EmptyState } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="full-center notfound-page">
      <div className="notfound-inner">
        <Brand />
        <EmptyState
          icon={<Compass size={26} />}
          title="This page is not in the story"
          text="The address may be mistyped, or the page moved. Your manuscripts are safe in the library."
          action={
            <Link to="/" className="btn btn-primary btn-md">
              <span className="btn-label">Back to library</span>
            </Link>
          }
        />
      </div>
    </div>
  );
}
