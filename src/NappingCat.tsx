import { useLayoutEffect, useRef } from 'react'
import './napping-cat.css'

// Work in the same 1672 × 941 coordinates as the study. These small pieces
// share the original paper and pigments. The chest, whiskers and half-open
// eyes are visible only as the cat moves. The two forepaws stay planted.
export function NappingCat({pet}:{pet:number}) {
  const cat=useRef<SVGSVGElement>(null)
  const lastPet=useRef(pet)
  useLayoutEffect(()=>{
    if(lastPet.current===pet)return
    lastPet.current=pet
    // Play the finite response without restarting the room's slow clock.
    for(const a of cat.current?.getAnimations({subtree:true})??[]){
      if(a.effect?.getTiming().iterations===1){
        a.currentTime=0
        a.play()
      }
    }
  },[pet])
  return <svg ref={cat} className="napping-cat" aria-hidden="true" viewBox="0 0 212 147" preserveAspectRatio="none"
    style={{left:605/1672*100+'%',top:538/941*100+'%',width:212/1672*100+'%',height:147/941*100+'%'}}>
    <defs>
      <clipPath id="cat-reveal-left">
        <path d="M640 603Q628 571 638 571Q646 571 660 584L656 600Z"/>
      </clipPath>
      <clipPath id="cat-reveal-right">
        <path d="M683 579Q699 550 707 569L710 582L689 580Z"/>
      </clipPath>
      <filter id="cat-soften" filterUnits="userSpaceOnUse" x="628" y="557" width="88" height="48">
        <feGaussianBlur stdDeviation=".8"/>
      </filter>
      <clipPath id="cat-crown">
        <path d="M684 585Q690 578 708 579L709 593L705 594L704 593L700 595L698 593L696 594L694 591L691 591L690 588L688 589Z"/>
      </clipPath>
      <clipPath id="cat-coat">
        <path d="M708 577Q718 573 723 572L724 571L727 572L730 570L733 571L735 570L741 571Q755 571 762 578
          C778 582 788 602 787 615Q780 628 757 630L755 629L748 632L743 630L740 632L735 629L731 630L718 625L704 615Z"/>
      </clipPath>
      <clipPath id="cat-ear-left">
        <path d="M641 605C637 597 633 576 639 573Q647 574 659 584L656 593Z"/>
      </clipPath>
      <clipPath id="cat-ear-right">
        <path d="M684 585C688 574 694 565 698 565Q707 566 708 595L705 593L702 593L701 590L699 593L695 589L693 590L690 586L688 588L688 584Z"/>
      </clipPath>
      <clipPath id="cat-face">
        <path d="M637 619L639 619L637 616L639 616L637 613L639 613L637 610L639 610L638 607L640 607L639 604
          C642 597 649 592 652 588L654 589L655 587Q663 579 670 580L669 578L682 579L687 577L685 584
          L696 588L706 592L711 596L712 594L714 600L717 598L717 602L720 601L718 605L721 604L718 608L722 608
          L718 611L721 613L717 614L719 617L715 618L716 620L714 622Q699 637 674 638L670 639L669 638
          C654 636 644 633 640 627L638 625L640 624L638 622L640 622Z"/>
      </clipPath>
      <clipPath id="cat-tail-tip">
        <path d="M717 646L720 644L718 643L721 641L719 640L723 640L722 639L726 638L725 637L730 637L730 635L734 636
          Q752 633 768 627L776 647Q751 655 739 655Q726 656 718 650Z"/>
      </clipPath>
      <radialGradient id="cat-chin">
        <stop stopColor="#7e4939" stopOpacity=".83"/><stop offset="1" stopColor="#955336" stopOpacity="0"/>
      </radialGradient>
      <radialGradient id="cat-iris" cy=".2" r=".85">
        <stop stopColor="#342c23"/><stop offset=".56" stopColor="#8b6238"/><stop offset=".93" stopColor="#d9aa62"/><stop offset="1" stopColor="#563c2b"/>
      </radialGradient>
      <g id="cat-eye">
        <path fill="#603b2e" d="M-6.6-.3Q-6-6 0-6Q6-5 6 .1Q5 5 0 5Q-5 5-6.6-.3"/>
        <ellipse fill="url(#cat-iris)" rx="5.5" ry="4.7"/>
        <ellipse fill="#2c2421" cx="-.5" rx="3.4" ry="4.3"/>
        <path fill="#352722" d="M-7 .6Q-6-6-1-6Q6-6 7 .7Q5-3 0-4.3Q-5-4-7 .6Z"/>
        <circle cx="-2.8" cy="-2" r="1.4" fill="#fffced"/>
        <circle cx="1.9" cy=".7" r=".7" fill="#fae5bb"/>
      </g>
    </defs>
    <g transform="translate(-605 -538)">
      {/* Fill just the narrow overlaps exposed when an ear flicks. */}
      <g filter="url(#cat-soften)">
        <g clipPath="url(#cat-reveal-left)"><use href="#study" transform="translate(34 -6.4)"/></g>
        <g clipPath="url(#cat-reveal-right)"><use href="#study" transform="translate(-56 10.6)"/></g>
        <g clipPath="url(#cat-crown)"><use href="#study" transform="translate(-32 -6)"/></g>
      </g>
      <g className="cat-breath">
        <use href="#study" clipPath="url(#cat-coat)"/>
      </g>
      <g className="cat-tail">
        <ellipse cx="742" cy="653.2" rx="25" ry="6.2" fill="url(#cat-chin)" opacity=".75"/>
        <use href="#study" clipPath="url(#cat-tail-tip)"/>
      </g>
      <g className="cat-head">
        <ellipse cx="673" cy="635" rx="30" ry="7" fill="url(#cat-chin)" opacity=".83"/>
        <path fill="#bd8149" d="M645 599Q649 587 653 584L654 585L658 584L654 595Z"/>
        <g className="cat-ear"><use href="#study" clipPath="url(#cat-ear-left)"/></g>
        <use href="#study" clipPath="url(#cat-face)"/>
        <g filter="url(#cat-soften)">
          <g clipPath="url(#cat-crown)"><use href="#study" transform="translate(-32 -6)"/></g>
        </g>
        <g className="cat-far-ear"><use href="#study" clipPath="url(#cat-ear-right)"/></g>
        <g className="cat-eyes">
          <use href="#cat-eye" transform="translate(658 613.8) rotate(11)"/>
          <use href="#cat-eye" transform="translate(687.9 610.8) rotate(-21)"/>
        </g>
        <g className="cat-whiskers" stroke="#fff2dc" strokeWidth=".68" strokeLinecap="round">
          <path d="M654 622Q636 621 623 626M654 625Q633 629 628 635M652 627Q638 632 634 638"/>
          <path d="M691 620Q716 616 728 618M693 622Q714 622 732 631M691 624Q714 626 724 636"/>
        </g>
      </g>
    </g>
  </svg>
}
