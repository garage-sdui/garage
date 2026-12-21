import { redirect } from 'next/navigation';
import { fetchNav, GatewayError, pathOfScreen } from '../src/gateway';

export default async function Home() {
  try {
    redirect(pathOfScreen((await fetchNav()).navigation.start));
  } catch (error) {
    if (error instanceof GatewayError) {
      if (error.code === 'SIGN_IN_REQUIRED') redirect('/sign-in');
      return <p role="alert" className="rounded-sm border-l-4 border-danger bg-danger-tint p-md">The service is not answering yet. Try again in a moment.</p>;
    }
    throw error;
  }
}
