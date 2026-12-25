import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Character {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
}

@Component({
  selector: 'app-character-showcase',
  imports: [RouterLink],
  templateUrl: './character-showcase.html',
  styleUrl: './character-showcase.css',
})
export class CharacterShowcase {
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly cover = input.required<string>();
  readonly characters = input.required<readonly Character[]>();
  readonly prepare = output<Character>();
  readonly share = output<Character>();
}
