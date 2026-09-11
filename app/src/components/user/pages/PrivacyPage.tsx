// components/user/pages/PrivacyPage.jsx
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

const sections = [
  {
    title: 'Information we collect',
    items: [
      'Contact and account details you provide, such as your name, user name, email address, phone number, and password credentials handled by Firebase Authentication.',
      'Volunteer activity details, including signups, event RSVPs, mailing-list subscriptions, forum posts and replies, votes, flags, profile updates, profile messages you send to the site administrator, and documents or files you choose to upload.',
      'Administrative and support information, such as error reports, browser or device details, IP address data processed by Firebase services, security tokens, and usage information needed to operate and protect the site.',
    ],
  },
  {
    title: 'How we use information',
    items: [
      'To create and manage accounts, coordinate volunteer activities, handle event participation, publish approved community content, and respond to support or safety issues.',
      'To review and respond to messages you submit from your user profile, including the topic you choose and the freeform message you provide.',
      'To protect the site from abuse, enforce moderation decisions, maintain security, troubleshoot errors, and improve reliability.',
      'To send messages related to volunteer coordination, account activity, mailing-list subscriptions, or changes to services and policies.',
    ],
  },
  {
    title: 'How information is shared',
    items: [
      'We do not sell personal information.',
      'We share information with service providers that help operate the site, including Firebase and Google Cloud services for hosting, authentication, database, storage, security, and cloud functions.',
      'We may disclose information if required by law, to protect rights and safety, to investigate abuse, or with your direction or consent.',
    ],
  },
  {
    title: 'Your choices',
    items: [
      'You can update account profile details from your profile or account settings when signed in.',
      'You can message the site administrator from your signed-in profile by choosing a topic and sending a short freeform message.',
      'You can request account deletion through the account settings flow, which removes or anonymizes related data where supported by the service.',
      'You can unsubscribe from mailing-list communications by contacting the site administrator or using any unsubscribe process provided in a message.',
      'You can control cookies and similar storage through your browser, though blocking essential storage may prevent sign-in or security features from working.',
    ],
  },
  {
    title: 'Retention and security',
    items: [
      'We keep information only as long as reasonably needed for volunteer coordination, site operation, legal obligations, security, backups, and dispute prevention.',
      'We use Firebase security rules, server-side callable functions, authentication checks, and role-based admin access to limit who can read or change data.',
      'No online service can guarantee perfect security, but we work to protect information using reasonable technical and organizational safeguards.',
    ],
  },
];

export default function PrivacyPage() {
  const { setPage } = useApp();
  return (
    <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 max-w-4xl mx-auto">
      <button onClick={() => setPage('home')} className="flex items-center gap-2 text-teal-600 hover:text-teal-700 mb-4"><ArrowLeft size={18} />Back</button>
      <h1 className="text-2xl font-bold text-gray-800 mb-2">Privacy Policy</h1>
      <p className="text-sm text-gray-500 mb-6">Last updated September 11, 2026</p>
      <div className="text-gray-600 space-y-6 text-sm leading-relaxed">
        <p>
          WatershedCrew is a volunteer coordination site. This policy explains the general types of information
          we collect, how we use it, and the choices available to visitors, volunteers, and administrators.
        </p>

        {sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-lg font-semibold text-gray-800">{section.title}</h2>
            <ul className="list-disc pl-5 space-y-2">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-gray-800">Children's privacy</h2>
          <p>
            This site is not directed to children under 13. If you believe a child has provided personal
            information without appropriate permission, contact the site administrator so the information can be reviewed.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-gray-800">Policy updates</h2>
          <p>
            We may update this policy as the site changes. The updated date above shows when this page was last revised.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-gray-800">Contact</h2>
          <p>
            For privacy, account, or volunteer-site questions, email{' '}
            <a className="text-teal-600 hover:text-teal-700" href="mailto:tilleryvolunteeradmin@gmail.com">
              tilleryvolunteeradmin@gmail.com
            </a>.
          </p>
        </section>
      </div>
    </div>
  );
}
