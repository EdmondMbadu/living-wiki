import { Component, DestroyRef, inject, signal } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';

type Pass = {
  id: 'review' | 'ninety' | 'annual' | 'venture';
  name: string;
  price: number;
  term: string;
  description: string;
  features: string[];
  button: string;
  detail?: string;
  example?: string;
};

const passes: Pass[] = [
  {
    id: 'review',
    name: 'Free Review',
    price: 0,
    term: 'one review',
    description: 'Get a fresh perspective on one decision.',
    features: [
      'One question or PDF',
      'A guided text conversation',
      'Up to 3 voice minutes',
      'Personal review by email',
    ],
    button: 'See a sample review',
  },
  {
    id: 'ninety',
    name: 'Mastermind 90',
    price: 19,
    term: '90 days',
    description: 'Test an idea or work toward a deadline.',
    features: [
      '20 voice minutes',
      '3 months of text access',
      'One project wiki',
      '13 weekly briefings',
      '65 suggested actions',
    ],
    button: 'Explore 90 days',
    detail:
      'Use a single project wiki to keep your decisions, notes and results together. Each week, pick from five suggested actions and bring back what you learned.',
    example:
      'Opening a bakery? Spend the first month testing recipes with paying customers, the next refining costs, and the last deciding whether to sign a lease.',
  },
  {
    id: 'annual',
    name: 'Mastermind 365',
    price: 49,
    term: 'year',
    description: 'Stay with one project for less than $1 a week.',
    features: [
      '60 voice minutes',
      '12 months of text access',
      'One project wiki',
      '52 weekly briefings',
      '260 suggested actions',
    ],
    button: 'Explore 365 days',
    detail:
      'Keep a year of questions, decisions and experiments in a single project wiki. Return to your AI advisors as the project changes. Each of the 52 briefings draws on your progress to suggest five next steps.',
    example:
      'Writing a book? Use the first weeks to test the premise with readers. Later, return with chapters, compare feedback and plan the launch using the same project history.',
  },
  {
    id: 'venture',
    name: 'Venture',
    price: 199,
    term: 'year',
    description: 'Compare strategies across several projects.',
    features: [
      'Everything in 365',
      '240 total voice minutes',
      'Multiple project wikis',
      '12 strategy deep dives',
      'Quarterly plan reviews',
    ],
    button: 'Explore Venture',
    detail:
      'Mastermind Venture includes the annual briefings, text access and 240 total voice minutes. Keep projects separate, explore 12 strategic decisions in depth, and revisit the plan each quarter. Each deep dive includes a detailed brief you can use with other AI tools.',
    example:
      'Expanding a business? Compare two markets in separate wikis, review the case for each, and take detailed research briefs to the AI tools you already use.',
  },
];

const examples = [
  {
    label: 'A business',
    title: 'Would anyone pay for a Saturday baking class?',
    actions: [
      ['Set a target', 'Choose the smallest class size that would cover your costs.'],
      ['Test the offer', 'Show a menu and a price to five past customers.'],
      ['Check the numbers', 'Get two quotes for a kitchen and four hours of prep time.'],
      ['Ask for a commitment', 'Invite interested customers to reserve a place for one date.'],
      ['Make the call', 'Compare reservations with your target before booking the kitchen.'],
    ],
  },
  {
    label: 'A book',
    title: 'Which opening chapter makes readers want more?',
    actions: [
      ['Choose a reader', 'Write one sentence about who this book is for.'],
      ['Try two openings', 'Start one version with a scene and the other with a question.'],
      ['Share the drafts', 'Give each version to three readers without explaining the difference.'],
      ['Listen for curiosity', 'Ask each reader what they hope happens next.'],
      ['Choose a direction', 'Keep the opening that prompted the most specific questions.'],
    ],
  },
];

@Component({
  selector: 'app-mastermind-pricing',
  imports: [RouterLink],
  templateUrl: './mastermind-pricing.html',
  styleUrl: './mastermind-pricing.css',
})
export class MastermindPricing {
  constructor() {
    // Keep proposed offers out of search results until the passes are available.
    const meta = inject(Meta);
    const tag = meta.addTag({ name: 'robots', content: 'noindex' });
    inject(DestroyRef).onDestroy(() => {
      if (tag) meta.removeTagElement(tag);
    });
  }

  readonly passes = passes;
  readonly examples = examples;
  readonly week = signal(examples[0]);
  readonly selected = signal<Pass | null>(null);
  readonly address = 'info@livingwiki.com';
  readonly prompt =
    'Draft a short invitation for a Saturday bread-making class. Include placeholders for the date, price and venue. End by asking the reader to reserve a place. Keep it under 80 words.';
  readonly copyLabel = signal('Copy prompt');
  readonly questions = [
    [
      'Who will I be talking to?',
      'The advisors are AI simulations inspired by historical figures. Napoleon Hill is your guide. He helps you frame the decision and choose advisors with different approaches. Their responses are generated interpretations, not quotations or endorsements.',
    ],
    [
      'What’s in the free review?',
      'Describe a decision or bring a PDF. Your AI guide, inspired by Napoleon Hill, helps you choose two or three advisors. Your report shows where they disagree and gives you three steps to try.' +
        ' It also includes a prompt you can copy into your preferred AI tool.',
    ],
    [
      'Do I need to upload a document?',
      'No. You can start with a question in your own words. A PDF is optional if you want the advisors to consider a proposal, draft or plan.',
    ],
    [
      'How do the voice and text limits work?',
      'Voice minutes are shared across advisors for the full term. The free review includes a short text conversation and up to three shared voice minutes. The proposed paid plans include up to 50 text exchanges per month. You can keep using text after your voice minutes run out, within that limit.',
    ],
    [
      'What is a project wiki?',
      'It’s a working record of your goal, decisions, notes and results. When you return, you can pick up a question from last week and see what changed. Venture and Studio include separate wikis for different projects.',
    ],
    [
      'Does my pass renew automatically?',
      'No. Each price is a single upfront payment in U.S. dollars for the term shown. A year of Mastermind 365 costs $49 in total. You decide whether to continue at the end.',
    ],
    [
      'Can I buy a pass today?',
      'This is a preview of the proposed plans. You can explore a sample review and briefing here. For availability, open the plan you’re interested in and email LivingWiki. No payments are taken on this page.',
    ],
  ];
  inquiry(name: string) {
    const subject =
      name === 'Venture Studio' ? 'Venture Studio pilot inquiry' : name + ' availability';
    const body =
      'Hello LivingWiki,\n\nI’m interested in ' +
      name +
      '. Could you tell me about availability and how to get started?\n\nThank you!';
    return (
      'mailto:' +
      this.address +
      '?subject=' +
      encodeURIComponent(subject) +
      '&body=' +
      encodeURIComponent(body)
    );
  }
  show(pass: Pass, dialog: HTMLDialogElement) {
    this.copyLabel.set('Copy prompt');
    this.selected.set(pass);
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  async copyPrompt(text: HTMLElement) {
    try {
      await navigator.clipboard.writeText(this.prompt);
      this.copyLabel.set('Copied ✓');
    } catch {
      window.getSelection()?.selectAllChildren(text);
      this.copyLabel.set('Select Copy on your device');
    }
  }
}
