/* Shared SHOWAVE elements browser. UNDOCUMENTED — inferring: this operator-
   requested library extends manual/sources.htm and stills.htm; selected SVGs
   enter the existing still-media transaction, never bypass Preview admission.
   Iconify API: https://iconify.design/docs/api/search.html, /api/icon-data.html
   and /api/hosts.html (public hosts are interchangeable mirrors). Each icon set
   below was checked against its upstream LICENSE on 2026-10-20; sets whose terms
   need per-icon authors, exclude brand art, changed after the served version,
   rest on non-redistributable art or exclude asset pickers (game-icons, mdi, ri,
   openmoji, flagpack, circle-flags, streamline) are deliberately absent. */
(function (global) {
  'use strict';
  const NS='http://www.w3.org/2000/svg',APIS=Object.freeze(['https://api.iconify.design','https://api.simplesvg.com','https://api.unisvg.com']),API=APIS[0];
  const MIT='Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.';
  const ISC='Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.';
  // Apache-2.0 section 4(a) asks that recipients receive the licence itself, so it travels in every file.
  const APACHE='\n                                 Apache License\n                           Version 2.0, January 2004\n                        http://www.apache.org/licenses/\n\n   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION\n\n   1. Definitions.\n\n      "License" shall mean the terms and conditions for use, reproduction,\n      and distribution as defined by Sections 1 through 9 of this document.\n\n      "Licensor" shall mean the copyright owner or entity authorized by\n      the copyright owner that is granting the License.\n\n      "Legal Entity" shall mean the union of the acting entity and all\n      other entities that control, are controlled by, or are under common\n      control with that entity. For the purposes of this definition,\n      "control" means (i) the power, direct or indirect, to cause the\n      direction or management of such entity, whether by contract or\n      otherwise, or (ii) ownership of fifty percent (50%) or more of the\n      outstanding shares, or (iii) beneficial ownership of such entity.\n\n      "You" (or "Your") shall mean an individual or Legal Entity\n      exercising permissions granted by this License.\n\n      "Source" form shall mean the preferred form for making modifications,\n      including but not limited to software source code, documentation\n      source, and configuration files.\n\n      "Object" form shall mean any form resulting from mechanical\n      transformation or translation of a Source form, including but\n      not limited to compiled object code, generated documentation,\n      and conversions to other media types.\n\n      "Work" shall mean the work of authorship, whether in Source or\n      Object form, made available under the License, as indicated by a\n      copyright notice that is included in or attached to the work\n      (an example is provided in the Appendix below).\n\n      "Derivative Works" shall mean any work, whether in Source or Object\n      form, that is based on (or derived from) the Work and for which the\n      editorial revisions, annotations, elaborations, or other modifications\n      represent, as a whole, an original work of authorship. For the purposes\n      of this License, Derivative Works shall not include works that remain\n      separable from, or merely link (or bind by name) to the interfaces of,\n      the Work and Derivative Works thereof.\n\n      "Contribution" shall mean any work of authorship, including\n      the original version of the Work and any modifications or additions\n      to that Work or Derivative Works thereof, that is intentionally\n      submitted to Licensor for inclusion in the Work by the copyright owner\n      or by an individual or Legal Entity authorized to submit on behalf of\n      the copyright owner. For the purposes of this definition, "submitted"\n      means any form of electronic, verbal, or written communication sent\n      to the Licensor or its representatives, including but not limited to\n      communication on electronic mailing lists, source code control systems,\n      and issue tracking systems that are managed by, or on behalf of, the\n      Licensor for the purpose of discussing and improving the Work, but\n      excluding communication that is conspicuously marked or otherwise\n      designated in writing by the copyright owner as "Not a Contribution."\n\n      "Contributor" shall mean Licensor and any individual or Legal Entity\n      on behalf of whom a Contribution has been received by Licensor and\n      subsequently incorporated within the Work.\n\n   2. Grant of Copyright License. Subject to the terms and conditions of\n      this License, each Contributor hereby grants to You a perpetual,\n      worldwide, non-exclusive, no-charge, royalty-free, irrevocable\n      copyright license to reproduce, prepare Derivative Works of,\n      publicly display, publicly perform, sublicense, and distribute the\n      Work and such Derivative Works in Source or Object form.\n\n   3. Grant of Patent License. Subject to the terms and conditions of\n      this License, each Contributor hereby grants to You a perpetual,\n      worldwide, non-exclusive, no-charge, royalty-free, irrevocable\n      (except as stated in this section) patent license to make, have made,\n      use, offer to sell, sell, import, and otherwise transfer the Work,\n      where such license applies only to those patent claims licensable\n      by such Contributor that are necessarily infringed by their\n      Contribution(s) alone or by combination of their Contribution(s)\n      with the Work to which such Contribution(s) was submitted. If You\n      institute patent litigation against any entity (including a\n      cross-claim or counterclaim in a lawsuit) alleging that the Work\n      or a Contribution incorporated within the Work constitutes direct\n      or contributory patent infringement, then any patent licenses\n      granted to You under this License for that Work shall terminate\n      as of the date such litigation is filed.\n\n   4. Redistribution. You may reproduce and distribute copies of the\n      Work or Derivative Works thereof in any medium, with or without\n      modifications, and in Source or Object form, provided that You\n      meet the following conditions:\n\n      (a) You must give any other recipients of the Work or\n          Derivative Works a copy of this License; and\n\n      (b) You must cause any modified files to carry prominent notices\n          stating that You changed the files; and\n\n      (c) You must retain, in the Source form of any Derivative Works\n          that You distribute, all copyright, patent, trademark, and\n          attribution notices from the Source form of the Work,\n          excluding those notices that do not pertain to any part of\n          the Derivative Works; and\n\n      (d) If the Work includes a "NOTICE" text file as part of its\n          distribution, then any Derivative Works that You distribute must\n          include a readable copy of the attribution notices contained\n          within such NOTICE file, excluding those notices that do not\n          pertain to any part of the Derivative Works, in at least one\n          of the following places: within a NOTICE text file distributed\n          as part of the Derivative Works; within the Source form or\n          documentation, if provided along with the Derivative Works; or,\n          within a display generated by the Derivative Works, if and\n          wherever such third-party notices normally appear. The contents\n          of the NOTICE file are for informational purposes only and\n          do not modify the License. You may add Your own attribution\n          notices within Derivative Works that You distribute, alongside\n          or as an addendum to the NOTICE text from the Work, provided\n          that such additional attribution notices cannot be construed\n          as modifying the License.\n\n      You may add Your own copyright statement to Your modifications and\n      may provide additional or different license terms and conditions\n      for use, reproduction, or distribution of Your modifications, or\n      for any such Derivative Works as a whole, provided Your use,\n      reproduction, and distribution of the Work otherwise complies with\n      the conditions stated in this License.\n\n   5. Submission of Contributions. Unless You explicitly state otherwise,\n      any Contribution intentionally submitted for inclusion in the Work\n      by You to the Licensor shall be under the terms and conditions of\n      this License, without any additional terms or conditions.\n      Notwithstanding the above, nothing herein shall supersede or modify\n      the terms of any separate license agreement you may have executed\n      with Licensor regarding such Contributions.\n\n   6. Trademarks. This License does not grant permission to use the trade\n      names, trademarks, service marks, or product names of the Licensor,\n      except as required for reasonable and customary use in describing the\n      origin of the Work and reproducing the content of the NOTICE file.\n\n   7. Disclaimer of Warranty. Unless required by applicable law or\n      agreed to in writing, Licensor provides the Work (and each\n      Contributor provides its Contributions) on an "AS IS" BASIS,\n      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or\n      implied, including, without limitation, any warranties or conditions\n      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A\n      PARTICULAR PURPOSE. You are solely responsible for determining the\n      appropriateness of using or redistributing the Work and assume any\n      risks associated with Your exercise of permissions under this License.\n\n   8. Limitation of Liability. In no event and under no legal theory,\n      whether in tort (including negligence), contract, or otherwise,\n      unless required by applicable law (such as deliberate and grossly\n      negligent acts) or agreed to in writing, shall any Contributor be\n      liable to You for damages, including any direct, indirect, special,\n      incidental, or consequential damages of any character arising as a\n      result of this License or out of the use or inability to use the\n      Work (including but not limited to damages for loss of goodwill,\n      work stoppage, computer failure or malfunction, or any and all\n      other commercial damages or losses), even if such Contributor\n      has been advised of the possibility of such damages.\n\n   9. Accepting Warranty or Additional Liability. While redistributing\n      the Work or Derivative Works thereof, You may choose to offer,\n      and charge a fee for, acceptance of support, warranty, indemnity,\n      or other liability obligations and/or rights consistent with this\n      License. However, in accepting such obligations, You may act only\n      on Your own behalf and on Your sole responsibility, not on behalf\n      of any other Contributor, and only if You agree to indemnify,\n      defend, and hold each Contributor harmless for any liability\n      incurred by, or claims asserted against, such Contributor by reason\n      of your accepting any such warranty or additional liability.\n\n   END OF TERMS AND CONDITIONS\n\n   APPENDIX: How to apply the Apache License to your work.\n\n      To apply the Apache License to your work, attach the following\n      boilerplate notice, with the fields enclosed by brackets "[]"\n      replaced with your own identifying information. (Don\'t include\n      the brackets!)  The text should be enclosed in the appropriate\n      comment syntax for the file format. We also recommend that a\n      file or class name and description of purpose be included on the\n      same "printed page" as the copyright notice for easier\n      identification within third-party archives.\n\n   Copyright [yyyy] [name of copyright owner]\n\n   Licensed under the Apache License, Version 2.0 (the "License");\n   you may not use this file except in compliance with the License.\n   You may obtain a copy of the License at\n\n       http://www.apache.org/licenses/LICENSE-2.0\n\n   Unless required by applicable law or agreed to in writing, software\n   distributed under the License is distributed on an "AS IS" BASIS,\n   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.\n   See the License for the specific language governing permissions and\n   limitations under the License.\n';
  const LICENSES=Object.freeze({
    MIT:Object.freeze({title:'MIT',url:'https://opensource.org/license/mit',credit:false,shareAlike:false,text:MIT}),
    ISC:Object.freeze({title:'ISC',url:'https://opensource.org/license/isc-license-txt',credit:false,shareAlike:false,text:ISC}),
    'Apache-2.0':Object.freeze({title:'Apache-2.0',url:'https://www.apache.org/licenses/LICENSE-2.0',credit:false,shareAlike:false,text:APACHE}),
    'CC0-1.0':Object.freeze({title:'CC0 1.0',url:'https://creativecommons.org/publicdomain/zero/1.0/',credit:false,shareAlike:false,text:'Dedicated to the public domain under CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/'}),
    'CC-BY-4.0':Object.freeze({title:'CC BY 4.0',url:'https://creativecommons.org/licenses/by/4.0/',credit:true,shareAlike:false,text:'Licensed under Creative Commons Attribution 4.0 International: https://creativecommons.org/licenses/by/4.0/'})
  });
  // kind: icons (recolourable), colour, emoji or flags. credit is the licensor's own requested wording where one exists.
  const set=(name,kind,spdx,author,copyright,url,extra={})=>Object.freeze({name,kind,spdx,author,copyright,url,palette:kind!=='icons',...extra});
  const COLLECTIONS=Object.freeze({
    tabler:set('Tabler','icons','MIT','Paweł Kuna','Copyright (c) 2020-2026 Paweł Kuna','https://github.com/tabler/tabler-icons/blob/main/LICENSE'),
    ph:set('Phosphor','icons','MIT','Phosphor Icons','Copyright (c) 2023 Phosphor Icons','https://github.com/phosphor-icons/core/blob/main/LICENSE'),
    heroicons:set('Heroicons','icons','MIT','Tailwind Labs','Copyright (c) Tailwind Labs, Inc.','https://github.com/tailwindlabs/heroicons/blob/master/LICENSE'),
    'material-symbols':set('Material Symbols','icons','Apache-2.0','Google','Material Symbols by Google LLC','https://github.com/google/material-design-icons/blob/master/LICENSE'),
    fluent:set('Fluent UI System Icons','icons','MIT','Microsoft Corporation','Copyright (c) 2020 Microsoft Corporation','https://github.com/microsoft/fluentui-system-icons/blob/main/LICENSE'),
    lucide:set('Lucide','icons','ISC','Lucide Contributors','Copyright (c) 2026 Lucide Icons and Contributors','https://github.com/lucide-icons/lucide/blob/main/LICENSE',{extra:'Icons derived from the Feather project are also licensed under MIT.\nCopyright (c) 2013-present Cole Bemis\n\n'+MIT}),
    bi:set('Bootstrap Icons','icons','MIT','The Bootstrap Authors','Copyright (c) 2019-2024 The Bootstrap Authors','https://github.com/twbs/icons/blob/main/LICENSE'),
    iconoir:set('Iconoir','icons','MIT','Luca Burgio','Copyright (c) 2021 Luca Burgio','https://github.com/iconoir-icons/iconoir/blob/main/LICENSE'),
    mingcute:set('MingCute','icons','Apache-2.0','MingCute Design','MingCute Icon by MingCute Design','https://github.com/mingcute-design/mingcute-icons/blob/main/LICENSE'),
    carbon:set('Carbon','icons','Apache-2.0','IBM','Copyright 2015 IBM Corp.','https://github.com/carbon-design-system/carbon/blob/main/LICENSE'),
    hugeicons:set('Hugeicons','icons','MIT','Hugeicons','Copyright (c) 2025 Hugeicons\nCopyright (c) 2024 Halal Labs','https://github.com/hugeicons/hugeicons/blob/main/LICENSE.md'),
    healthicons:set('Health Icons','icons','CC0-1.0','Resolve to Save Lives','Health Icons (https://healthicons.org) by Resolve to Save Lives and volunteer contributors. The repository and package are also labelled MIT License, Copyright (c) 2021 Resolve to Save Lives.','https://github.com/resolvetosavelives/healthicons/blob/main/LICENSE'),
    solar:set('Solar','icons','CC-BY-4.0','480 Design and R4IN80W','Solar Icons Set by 480 Design and R4IN80W. SVGs corrected and extended by the Solar Icons project; extensions: Copyright (c) 2024 Hakim Saoudi, MIT. Source: https://github.com/480-Design/Solar-Icon-Set','https://creativecommons.org/licenses/by/4.0/',
      {credit:'Solar Icons Set by 480 Design and R4IN80W (https://www.figma.com/community/file/1166831539721848736), CC BY 4.0',extra:'Icons added by the Solar Icons project (https://github.com/saoudi-h/solar-icons) are also available under MIT:\n'+MIT}),
    'fluent-color':set('Fluent UI Color Icons','colour','MIT','Microsoft Corporation','Copyright (c) 2020 Microsoft Corporation','https://github.com/microsoft/fluentui-system-icons/blob/main/LICENSE'),
    'icon-park':set('IconPark','colour','Apache-2.0','ByteDance','Copyright 2019-present Bytedance Inc.','https://github.com/bytedance/IconPark/blob/master/LICENSE'),
    'fluent-emoji-flat':set('Fluent Emoji','emoji','MIT','Microsoft Corporation','Copyright (c) Microsoft Corporation.','https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE'),
    noto:set('Noto Emoji','emoji','Apache-2.0','Google','Copyright 2013 Google, Inc. All Rights Reserved.\nAuthors: Google Inc.; Arjen Nienhuis (SVG cleanup).','https://github.com/googlefonts/noto-emoji/blob/main/2D/svg/LICENSE'),
    twemoji:set('Twemoji','emoji','CC-BY-4.0','Twitter, Inc. and other contributors','Copyright (c) 2014-2021 Twitter\nCopyright (c) 2022-present Jason Sofonia & Justine De Caires','https://github.com/jdecked/twemoji/blob/main/LICENSE-GRAPHICS',{credit:'Twemoji graphics by Twitter, Inc. and other contributors, maintained by Jason Sofonia & Justine De Caires (https://github.com/jdecked/twemoji), CC BY 4.0'}),
    // Circle Flags is absent: most of its country art derives from Freepik/Flaticon, which forbids redistribution.
    flag:set('Flag Icons','flags','MIT','Panayiotis Lipiridis','Copyright (c) 2013 Panayiotis Lipiridis','https://github.com/lipis/flag-icons/blob/main/LICENSE')
  });
  // Statute-protected or non-free marks inside otherwise open sets: Olympic rings, and the EAC, Pacific
  // Community, UN and EU flags. Streamline is absent because its terms exclude asset pickers like this one.
  const BLOCKED=Object.freeze({tabler:/(?:^|-)olympics?(?:-|$)/,flag:/^(?:eac|pc|un|eu|arab|asean|cefta)(?:-|$)/});
  const KINDS=Object.freeze({icons:'Icons',colour:'Colour icons',emoji:'Emoji',flags:'Flags'});
  // Shown before a search so every tab opens with content. Each id was checked against the published set data.
  const FEATURED=Object.freeze({
    icons:Object.freeze('broadcast microphone microphone-2 video camera device-tv movie music headphones speakerphone player-play player-pause player-record volume calendar-event clock alarm map-pin world phone mail message-circle heart star thumb-up users user trophy gift bell share qrcode wifi bolt flame confetti sparkles crown building-church school ball-football ticket shopping-cart cash pig-money home photo mood-smile'.split(' ').map(name=>'tabler:'+name)),
    colour:Object.freeze('mic video calendar chat heart people alert gift star trophy clock globe location-ripple mail megaphone-loud camera'.split(' ').map(name=>'fluent-color:'+name+'-24')),
    emoji:Object.freeze('red-heart fire party-popper clapping-hands thumbs-up face-with-tears-of-joy smiling-face-with-heart-eyes star-struck hundred-points sparkles trophy musical-notes microphone movie-camera television globe-showing-europe-africa raising-hands folded-hands waving-hand rocket light-bulb check-mark-button cross-mark warning megaphone bell calendar alarm-clock hourglass-not-done money-bag wrapped-gift balloon confetti-ball crown gem-stone glowing-star high-voltage rainbow sun eyes thinking-face grinning-face-with-big-eyes smiling-face-with-sunglasses partying-face loudly-crying-face flexed-biceps handshake studio-microphone headphone video-camera camera-with-flash soccer-ball basketball bullseye red-circle speech-balloon round-pushpin memo church drum'.split(' ').map(name=>'fluent-emoji-flat:'+name)),
    // The 54 African Union member flags first, then widely requested others.
    flags:Object.freeze('dz ao bj bw bf bi cv cm cf td km cg cd ci dj eg gq er sz et ga gm gh gn gw ke ls lr ly mg mw ml mr mu ma mz na ne ng rw st sn sc sl so za ss sd tz tg tn ug zm zw gb us fr de cn in br jp ca ae sa'.split(' ').map(code=>'flag:'+code+'-4x3'))
  });
  const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));
  const colorValue=value=>/^#[\da-f]{6}$/i.test(String(value))?String(value):'#32A6FF';
  const records=[];
  // Wide originals keep their own view box, so a lower third is not padded into a square file.
  function shape(id,name,category,body,tags='',view=[100,100]){const side=Math.max(...view);records.push(Object.freeze({id:'showave:'+id,name,category,body,tags,source:'SHOWAVE',author:'SHOWAVE',license:Object.freeze({title:'Original SHOWAVE element',url:'',spdx:'LicenseRef-SHOWAVE-Original',attribution:false,shareAlike:false}),sourceUrl:'',view:Object.freeze(view),width:Math.round(512*view[0]/side),height:Math.round(512*view[1]/side)}));}
  const path=(d,extra='')=>'<path d="'+d+'" '+extra+'/>';
  const outline='fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"';
  const polygon=(sides,rotation=-Math.PI/2,inner=0)=>Array.from({length:inner?sides*2:sides},(_,i)=>{const a=rotation+i*Math.PI*2/(inner?sides*2:sides),r=inner&&i%2?inner:39;return (50+Math.cos(a)*r).toFixed(2)+','+(50+Math.sin(a)*r).toFixed(2);}).join(' ');
  shape('circle','Circle','Shapes','<circle cx="50" cy="50" r="39"/>','round dot');
  shape('square','Square','Shapes','<rect x="12" y="12" width="76" height="76"/>','block');
  shape('rounded-square','Rounded square','Shapes','<rect x="12" y="12" width="76" height="76" rx="16"/>','rectangle');
  shape('rectangle','Wide rectangle','Shapes','<rect x="6" y="27" width="88" height="46" rx="3"/>','lower third bar');
  shape('pill','Pill','Shapes','<rect x="6" y="28" width="88" height="44" rx="22"/>','capsule');
  for(const [n,name] of [[3,'Triangle'],[5,'Pentagon'],[6,'Hexagon'],[8,'Octagon']])shape(name.toLowerCase(),name,'Shapes','<polygon points="'+polygon(n)+'"/>');
  shape('diamond','Diamond','Shapes','<polygon points="50,8 91,50 50,92 9,50"/>','rhombus');
  shape('heart','Heart','Shapes',path('M50 85C37 74 10 55 10 34C10 11 39 8 50 28C61 8 90 11 90 34C90 55 63 74 50 85Z'),'love');
  shape('cloud','Cloud','Shapes',path('M26 77C4 77 4 45 24 43C20 18 61 10 69 38C94 33 101 77 75 77Z'),'weather');
  shape('speech','Speech bubble','Shapes',path('M10 15H90V71H45L23 88V71H10Z'),'quote talk');
  shape('quote','Quotation marks','Shapes',path('M12 24H42V53H28C28 67 36 68 42 70V81C19 77 12 66 12 49ZM57 24H87V53H73C73 67 81 68 87 70V81C64 77 57 66 57 49Z'),'text speech');
  shape('cross','Plus','Shapes',path('M40 10H60V40H90V60H60V90H40V60H10V40H40Z'),'add cross');
  shape('crescent','Crescent','Shapes',path('M78 14C32 3 7 49 32 78C48 97 76 91 88 74C48 83 28 33 78 14Z'),'moon');
  shape('right-arrow','Arrow right','Arrows',path('M10 37H56V15L92 50L56 85V63H10Z'),'direction next');
  shape('left-arrow','Arrow left','Arrows','<g transform="rotate(180 50 50)">'+path('M10 37H56V15L92 50L56 85V63H10Z')+'</g>','direction previous');
  shape('up-arrow','Arrow up','Arrows','<g transform="rotate(-90 50 50)">'+path('M10 37H56V15L92 50L56 85V63H10Z')+'</g>','direction');
  shape('down-arrow','Arrow down','Arrows','<g transform="rotate(90 50 50)">'+path('M10 37H56V15L92 50L56 85V63H10Z')+'</g>','direction');
  shape('thin-arrow','Fine arrow','Arrows',path('M10 50H87M65 28L87 50L65 72',outline),'line direction');
  shape('double-arrow','Two-way arrow','Arrows',path('M12 50H88M30 32L12 50L30 68M70 32L88 50L70 68',outline),'line direction');
  shape('chevron','Chevron','Arrows',path('M25 15L63 50L25 85H48L86 50L48 15Z'),'next');
  shape('double-chevron','Double chevron','Arrows',path('M12 22L40 50L12 78M52 22L80 50L52 78',outline),'next');
  shape('turn-arrow','Turn arrow','Arrows',path('M16 84V44Q16 22 40 22H82M64 6L83 22L64 39',outline),'curve');
  shape('line','Fine line','Lines',path('M8 50H92',outline),'divider horizontal');
  shape('double-line','Double line','Lines',path('M8 44H92M8 56H92',outline),'divider');
  shape('dashed-line','Dashed line','Lines',path('M8 50H92',outline+' stroke-dasharray="8 7"'),'divider dash');
  shape('dotted-line','Dotted line','Lines',path('M8 50H92',outline+' stroke-dasharray="0 9"'),'divider dots');
  shape('wave','Wave','Lines',path('M5 50Q16 24 28 50T51 50T74 50T97 50',outline),'wavy');
  shape('zigzag','Zigzag','Lines',path('M5 65L20 35L35 65L50 35L65 65L80 35L95 65',outline),'lightning');
  shape('arc','Arc','Lines',path('M10 76A40 40 0 0 1 80 23',outline),'curve');
  for(const [n,name,inner] of [[4,'Sparkle',10],[5,'Star',18],[8,'Starburst',26],[12,'Seal',32]])shape(name.toLowerCase(),name,'Badges','<polygon points="'+polygon(n,-Math.PI/2,inner)+'"/>','award celebration');
  shape('shield','Shield','Badges',path('M50 9L85 23V52C85 70 65 82 50 92C35 82 15 70 15 52V23Z'),'trust award');
  shape('ribbon','Ribbon','Badges',path('M7 30H93L79 50L93 70H7L21 50Z'),'banner label');
  shape('bookmark','Bookmark','Badges',path('M25 10H75V91L50 74L25 91Z'),'ribbon');
  shape('medal','Medal','Badges','<circle cx="50" cy="35" r="25"/>'+path('M31 55L20 91L44 79L50 63L56 79L80 91L69 55Z'),'award');
  shape('check','Check mark','Badges',path('M16 52L39 75L85 23','fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"'),'tick success');
  shape('circle-frame','Circle frame','Frames','<circle cx="50" cy="50" r="39" '+outline+'/>','border round');
  shape('square-frame','Square frame','Frames','<rect x="12" y="12" width="76" height="76" '+outline+'/>','border');
  shape('rounded-frame','Rounded frame','Frames','<rect x="12" y="12" width="76" height="76" rx="16" '+outline+'/>','border');
  shape('wide-frame','Wide frame','Frames','<rect x="6" y="25" width="88" height="50" rx="3" '+outline+'/>','border lower third');
  shape('corners','Corner brackets','Frames',path('M10 35V10H35M65 10H90V35M90 65V90H65M35 90H10V65',outline),'border crop');
  shape('double-frame','Double frame','Frames','<rect x="9" y="21" width="82" height="58" '+outline+'/><rect x="16" y="28" width="68" height="44" fill="none" stroke="currentColor" stroke-width="1"/>','border');
  shape('sun-rays','Sun rays','Decorations','<circle cx="50" cy="50" r="17"/>'+path('M50 8V23M50 77V92M8 50H23M77 50H92M20 20L30 30M70 70L80 80M20 80L30 70M70 30L80 20',outline),'light');
  shape('confetti','Confetti','Decorations',path('M15 18L24 28M77 18L69 28M14 75L23 68M81 76L72 66M47 8V20M9 47H23M77 48H91',outline)+'<circle cx="49" cy="50" r="7"/><circle cx="48" cy="81" r="4"/><circle cx="82" cy="31" r="3"/>','party celebration');
  shape('dots','Dot grid','Decorations',Array.from({length:16},(_,i)=>'<circle cx="'+(20+i%4*20)+'" cy="'+(20+Math.floor(i/4)*20)+'" r="4"/>').join(''),'pattern');
  shape('signal','Signal bars','Decorations',Array.from({length:7},(_,i)=>{const h=[20,44,62,80,62,44,20][i];return '<rect x="'+(10+i*12)+'" y="'+(50-h/2)+'" width="7" height="'+h+'" rx="3"/>';}).join(''),'audio sound music');
  shape('play','Play','Decorations','<circle cx="50" cy="50" r="39" '+outline+'/>'+path('M40 28L73 50L40 72Z'),'video media');
  // Broadcast originals. UNDOCUMENTED — inferring: operator-requested production graphics drawn for
  // SHOWAVE, not traced from another library. Lettering is stroked outlines, so files stay plain SVG.
  const GLYPHS=Object.freeze({A:[4,'M0 6V2L2 0L4 2V6M0 3.6H4'],B:[4,'M0 6V0H3L4 1V2L3 3H0M3 3L4 4V5L3 6H0'],C:[4,'M4 0H1L0 1V5L1 6H4'],E:[4,'M4 0H0V6H4M0 3H3'],F:[4,'M4 0H0V6M0 3H3'],G:[4,'M4 1L3 0H1L0 1V5L1 6H3L4 5V3H2'],I:[0,'M0 0V6'],K:[4,'M0 0V6M4 0L0 4M1.4 2.6L4 6'],L:[4,'M0 0V6H4'],N:[4,'M0 6V0L4 6V0'],O:[4,'M1 0H3L4 1V5L3 6H1L0 5V1Z'],R:[4,'M0 6V0H3L4 1V2L3 3H0M2 3L4 6'],S:[4,'M4 1L3 0H1L0 1V2L1 3H3L4 4V5L3 6H1L0 5'],U:[4,'M0 0V5L1 6H3L4 5V0'],V:[4,'M0 0L2 6L4 0'],W:[4,'M0 0L1 6L2 2L3 6L4 0'],' ':[1.5,'']});
  function lettering(text,cx,cy,height,color='#ffffff',weight=1.15){
    const glyphs=[...text].map(ch=>GLYPHS[ch]),scale=height/6,width=glyphs.reduce((sum,[w])=>sum+w,0)+1.6*(glyphs.length-1);let x=0;
    const parts=glyphs.map(([w,d])=>{const part=d?'<path transform="translate('+x.toFixed(2)+' 0)" d="'+d+'"/>':'';x+=w+1.6;return part;}).join('');
    return '<g transform="translate('+(cx-width*scale/2).toFixed(2)+' '+(cy-height/2).toFixed(2)+') scale('+scale.toFixed(4)+')" fill="none" stroke="'+color+'" stroke-width="'+weight+'" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="2">'+parts+'</g>';
  }
  const bold=width=>'fill="none" stroke="currentColor" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"';
  shape('live-badge','LIVE badge','Broadcast','<rect x="4" y="10" width="152" height="44" rx="8"/><circle cx="30" cy="32" r="7" fill="#ffffff"/>'+lettering('LIVE',94,32,20),'live stream on air',[160,64]);
  shape('on-air','ON AIR sign','Broadcast','<rect x="4" y="10" width="192" height="44" rx="22"/>'+lettering('ON AIR',100,32,20),'live studio light',[200,64]);
  shape('rec','REC indicator','Broadcast','<circle cx="26" cy="32" r="13"/>'+lettering('REC',96,32,22,'currentColor'),'record recording',[150,64]);
  shape('new-burst','NEW burst','Broadcast','<polygon points="'+polygon(12,-Math.PI/2,32)+'"/>'+lettering('NEW',50,50,16),'announcement starburst');
  shape('versus','VS badge','Broadcast','<circle cx="50" cy="50" r="39"/>'+lettering('VS',50,50,26),'versus match battle');
  shape('subscribe','Subscribe button','Broadcast','<rect x="4" y="10" width="232" height="44" rx="6"/>'+lettering('SUBSCRIBE',120,32,18),'channel call to action',[240,64]);
  shape('follow','Follow button','Broadcast','<rect x="4" y="10" width="192" height="44" rx="22"/>'+path('M31 22V42M21 32H41','fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"')+lettering('FOLLOW',116,32,18),'social call to action plus',[200,64]);
  shape('breaking','BREAKING bar','Broadcast','<polygon points="4,10 236,10 216,54 4,54"/>'+lettering('BREAKING',112,32,18),'news alert banner',[240,64]);
  shape('lower-third','Lower third bar','Broadcast','<rect x="2" y="20" width="316" height="42" rx="3"/><rect x="2" y="20" width="9" height="42" rx="2" fill="#ffffff" fill-opacity=".85"/>','name title caption',[320,80]);
  shape('lower-third-two','Two-line lower third','Broadcast','<rect x="2" y="10" width="300" height="36" rx="3"/><rect x="2" y="50" width="214" height="22" rx="3" fill-opacity=".55"/>','name title caption',[320,80]);
  shape('lower-third-angled','Angled lower third','Broadcast','<polygon points="2,18 296,18 318,62 2,62"/><polygon points="2,62 230,62 222,72 2,72" fill-opacity=".55"/>','name title caption slanted',[320,80]);
  shape('lower-third-pill','Pill lower third','Broadcast','<rect x="2" y="16" width="316" height="48" rx="24"/><circle cx="26" cy="40" r="17" fill="#ffffff" fill-opacity=".9"/>','name avatar caption',[320,80]);
  shape('ticker','Ticker bar','Broadcast','<rect x="2" y="6" width="396" height="28" rx="2"/><rect x="2" y="6" width="74" height="28" rx="2" fill="#ffffff" fill-opacity=".88"/>'+path('M84 13L92 20L84 27','fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"'),'crawl news headline',[400,40]);
  shape('score-bug','Score bug','Broadcast','<rect x="2" y="8" width="236" height="48" rx="6"/><rect x="94" y="14" width="52" height="36" rx="4" fill="#ffffff" fill-opacity=".9"/><rect x="118.5" y="20" width="3" height="24" rx="1.5"/>','sports scoreboard match',[240,64]);
  shape('countdown-ring','Countdown ring','Broadcast','<circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" stroke-width="10" stroke-opacity=".25"/>'+path('M50 12A38 38 0 1 1 12 50',bold(10)),'timer progress loading');
  shape('progress-bar','Progress bar','Broadcast','<rect x="2" y="12" width="296" height="16" rx="8" fill-opacity=".3"/><rect x="2" y="12" width="190" height="16" rx="8"/>','loading meter goal',[300,40]);
  shape('microphone','Microphone','Broadcast','<rect x="38" y="8" width="24" height="46" rx="12"/>'+path('M26 42V46Q26 70 50 70Q74 70 74 46V42M50 70V88M36 88H64',bold(6)),'podcast audio voice mic');
  shape('video-camera','Video camera','Broadcast','<rect x="6" y="28" width="60" height="44" rx="6"/>'+path('M70 43L94 30V70L70 57Z'),'camera recording film');
  shape('broadcast-waves','Broadcast waves','Broadcast','<circle cx="50" cy="50" r="9"/>'+path('M33 33A24 24 0 0 0 33 67M67 33A24 24 0 0 1 67 67M21 21A41 41 0 0 0 21 79M79 21A41 41 0 0 1 79 79',bold(6)),'signal antenna on air live wireless');
  shape('bell','Notification bell','Broadcast',path('M50 12C36 12 28 23 28 37V55L18 69H82L72 55V37C72 23 64 12 50 12Z')+'<circle cx="50" cy="80" r="8"/>','subscribe notify alert');
  shape('location-pin','Location pin','Broadcast',path('M50 8C33 8 22 21 22 37C22 59 50 92 50 92C50 92 78 59 78 37C78 21 67 8 50 8ZM50 25A12 12 0 1 0 50 49A12 12 0 1 0 50 25Z','fill-rule="evenodd"'),'map place venue marker');
  shape('stopwatch','Stopwatch','Broadcast','<circle cx="50" cy="56" r="32" '+bold(6)+'/>'+path('M42 10H58M50 10V24M50 56L64 42',bold(6)),'timer clock countdown');
  shape('callout-rounded','Rounded callout','Shapes',path('M16 12H84Q92 12 92 20V60Q92 68 84 68H42L24 88V68H16Q8 68 8 60V20Q8 12 16 12Z'),'speech talk comment bubble');
  shape('thought-bubble','Thought bubble','Shapes',path('M30 64C14 64 10 46 22 40C18 24 38 16 48 26C56 12 80 16 80 32C94 34 94 58 78 60C74 72 54 72 48 64C42 68 34 68 30 64Z')+'<circle cx="24" cy="78" r="6"/><circle cx="14" cy="90" r="3.5"/>','think idea cloud');
  shape('shout-burst','Shout burst','Shapes','<polygon points="50,6 58,28 80,14 72,38 96,40 76,54 92,74 66,68 62,94 50,74 36,94 34,68 8,76 24,54 4,40 28,36 20,12 42,28"/>','explosion comic pow');
  shape('screen-frame','16:9 screen frame','Frames','<rect x="4" y="4" width="152" height="82" rx="6" fill="none" stroke="currentColor" stroke-width="5"/>','picture in picture camera border widescreen',[160,90]);
  shape('portrait-frame','9:16 screen frame','Frames','<rect x="4" y="4" width="82" height="152" rx="6" fill="none" stroke="currentColor" stroke-width="5"/>','vertical phone story border',[90,160]);
  shape('camera-brackets','16:9 camera brackets','Frames',path('M6 26V6H30M130 6H154V26M154 64V84H130M30 84H6V64',bold(5)),'viewfinder crop border',[160,90]);
  shape('zigzag-band','Zigzag band','Decorations',path([18,44].map(y=>'M2 '+y+Array.from({length:16},(_,i)=>'L'+(14+i*12)+' '+(i%2?y:y-12)).join('')).join(''),'fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="square" stroke-linejoin="miter"'),'pattern border geometric',[196,50]);
  shape('diamond-band','Diamond band','Decorations',Array.from({length:8},(_,i)=>'<polygon points="'+(13+i*24)+',5 '+(24+i*24)+',25 '+(13+i*24)+',45 '+(2+i*24)+',25"'+(i%2?' fill-opacity=".45"':'')+'/>').join(''),'pattern border geometric weave',[196,50]);
  shape('triangle-band','Triangle band','Decorations',Array.from({length:11},(_,i)=>{const x=2+i*16,base=i%2?6:44,tip=i%2?44:6;return '<polygon points="'+x+','+base+' '+(x+32)+','+base+' '+(x+16)+','+tip+'"'+(i%2?' fill-opacity=".5"':'')+'/>';}).join(''),'pattern border geometric',[196,50]);
  shape('step-band','Step band','Decorations',path('M2 42'+Array.from({length:8},(_,i)=>'H'+(14+i*24)+'V'+(i%2?42:10)).join('')+'H194','fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="square" stroke-linejoin="miter"'),'pattern border meander key',[196,50]);
  shape('dot-band','Dot band','Decorations',[4,6,8,10,12,10,8,6,4].map((r,i)=>'<circle cx="'+(12+i*21.5)+'" cy="25" r="'+r+'"/>').join(''),'pattern border dots',[196,50]);
  shape('woven-strip','Woven strip','Decorations',Array.from({length:12},(_,i)=>'<rect x="'+(2+i*16)+'" y="'+(i%3?10:4)+'" width="12" height="'+(i%3?30:42)+'" rx="1"'+(i%2?' fill-opacity=".5"':'')+'/>').join(''),'pattern border textile geometric',[196,50]);
  const OFFLINE=Object.freeze(records);
  const byId=new Map(OFFLINE.map(record=>[record.id,record]));
  function local(query='',category='All'){
    const words=String(query).toLowerCase().trim().split(/\s+/).filter(Boolean);
    return OFFLINE.filter(r=>(category==='All'||category===r.category)&&words.every(word=>(r.name+' '+r.tags+' '+r.category).toLowerCase().includes(word)));
  }
  const KEY=/^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;
  // Brand marks keep their owners' trademark rights whatever the icon licence says; flag them for the operator.
  // A warning, not a block: some sets name brand art without a brand- prefix, so a false positive is acceptable.
  const BRANDS=/(?:^|-)(?:brand|brands|logo|logos|youtube|facebook|instagram|twitter|tiktok|whatsapp|google|gmail|microsoft|windows|outlook|teams|android|apple|amazon|aws|azure|spotify|twitch|discord|linkedin|github|gitlab|git|paypal|stripe|visa|mastercard|amex|netflix|snapchat|telegram|pinterest|reddit|skype|slack|vimeo|soundcloud|dribbble|behance|figma|adobe|wechat|messenger|meta|threads|bluesky|mastodon|patreon|kofi|rumble|xbox|playstation|steam|nintendo|openai|wordpress|chrome|firefox|safari|ubuntu|html5|css3|docker|npm|python|javascript)(?:-|$)/;
  const TRADEMARK='Brand logos are trademarks of their owners. Use one only to refer to that brand, never to suggest endorsement.';
  // Flag sets name icons by ISO 3166-1 code; the browser supplies the country name in the operator's language.
  const REGIONS=Object.freeze('ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw'.split(' '));
  const namers={};
  function regionName(code,english=false){
    const key=english?'en':'local';
    if(!(key in namers))try{namers[key]=new Intl.DisplayNames(english?['en']:[global.navigator?.language||'en','en'],{type:'region'});}catch(_){namers[key]=null;}
    try{const name=namers[key]?.of(code.toUpperCase());return name&&name!==code.toUpperCase()?name:'';}catch(_){return '';}
  }
  // Operators type country names in English or their own language, with or without accents.
  const plain=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const regionMatches=(code,term)=>{const wanted=plain(term);return code===wanted||[regionName(code),regionName(code,true)].some(name=>name&&plain(name).includes(wanted));};
  const FLAG_NAME=/^([a-z]{2})(?:-([a-z0-9]{2,3}))?-(4x3|1x1)$/;
  function iconName(collection,name){
    const flag=collection.kind==='flags'&&FLAG_NAME.exec(name),country=flag?regionName(flag[1]):'';
    return country?country+(flag[2]?' '+flag[2].toUpperCase():'')+(flag[3]==='1x1'?' (square)':''):name.replace(/-/g,' ');
  }
  function onlineRecord(id){
    const match=KEY.exec(String(id));
    if(!match||!Object.hasOwn(COLLECTIONS,match[1]))throw Error('This element collection is not supported.');
    if(BLOCKED[match[1]]?.test(match[2])||COLLECTIONS[match[1]].kind==='flags'&&!FLAG_NAME.test(match[2]))throw Error('This element is not offered because its owner restricts its use.');
    const collection=COLLECTIONS[match[1]],license=LICENSES[collection.spdx],creditLine=collection.credit||collection.name+' by '+collection.author+', '+license.title;
    return Object.freeze({id,name:iconName(collection,match[2]),category:KINDS[collection.kind],group:collection.kind,palette:collection.palette,brand:BRANDS.test(match[2]),
      source:collection.name,author:collection.author,sourceUrl:'https://icon-sets.iconify.design/'+match[1]+'/'+match[2]+'/',
      license:Object.freeze({title:license.title,url:collection.url,spdx:collection.spdx,credit:license.credit,shareAlike:license.shareAlike,creditLine,
        notice:[creditLine,collection.copyright,license.text,collection.extra].filter(Boolean).join('\n\n')}),width:512,height:512});
  }
  function prefixes(kind='icons',noCredit=false){return Object.keys(COLLECTIONS).filter(prefix=>COLLECTIONS[prefix].kind===kind&&!(noCredit&&LICENSES[COLLECTIONS[prefix].spdx].credit));}
  function featured(kind='icons',noCredit=false){const allowed=prefixes(kind,noCredit);return (FEATURED[kind]||[]).filter(id=>allowed.includes(id.split(':')[0])).map(onlineRecord);}
  function originalSVG(record,color){const verified=byId.get(record.id);if(!verified)throw Error('Unknown SHOWAVE element.');return '<svg xmlns="'+NS+'" width="'+verified.width+'" height="'+verified.height+'" viewBox="0 0 '+verified.view.join(' ')+'" fill="'+colorValue(color)+'" color="'+colorValue(color)+'">'+verified.body+'</svg>';}
  const ELEMENTS=new Set(['svg','g','path','circle','ellipse','rect','line','polyline','polygon','defs','clipPath','mask','linearGradient','radialGradient','stop','symbol','use']);
  const ATTRS=new Set(['viewBox','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','width','height','d','points','transform','fill','fill-rule','fill-opacity','stroke','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','stroke-opacity','opacity','color','clip-path','clip-rule','mask','id','offset','stop-color','stop-opacity','gradientUnits','gradientTransform','spreadMethod','fx','fy','fr','clipPathUnits','maskUnits','maskContentUnits','href','preserveAspectRatio']);
  const LOCAL_REF=/^#[a-zA-Z_][\w.-]*$/,REFERRERS=new Set(['use','linearGradient','radialGradient']);
  // Presentation attributes are parsed as CSS, so values are checked against a grammar rather than a
  // blocklist: no backslash escapes, paint is a colour or a local url(#id), masks and clips only url(#id).
  const LOCAL_URL='url\\(#[A-Za-z_][\\w.-]*\\)';
  const PAINT=new RegExp('^(?:'+LOCAL_URL+'|(?:rgba?|hsla?)\\([\\d\\s.,%+-]*\\)|[^()]*)$','i'),REFERENCE=new RegExp('^(?:none|'+LOCAL_URL+')$');
  const TRANSFORM=/^(?:\s*,?\s*(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([\d\s.,eE+-]*\))*\s*$/;
  function valueAllowed(name,value){
    if(/\\/.test(value))return false;
    if(name==='mask'||name==='clip-path')return REFERENCE.test(value.trim());
    if(['fill','stroke','color','stop-color'].includes(name))return PAINT.test(value.trim());
    if(name==='transform'||name==='gradientTransform')return TRANSFORM.test(value);
    return !/[()]/.test(value);
  }
  // Emoji and flag sets reuse shapes through <use href="#id">. Only same-file references are accepted;
  // cycles are refused and the fully expanded drawing is counted, so reuse cannot grow exponentially.
  function checkReferences(root){
    const ids=new Map(),cost=new Map(),visiting=new Set();
    if(root.getElementsByTagName('use').length>256)throw Error('The element is too complex.');
    (function index(node){if(node.nodeType!==1)return;const id=node.getAttribute('id');if(id&&!ids.has(id))ids.set(id,node);for(const child of Array.from(node.childNodes||[]))index(child);})(root);
    function weight(node,depth){
      if(node.nodeType!==1)return 0;
      if(cost.has(node))return cost.get(node);
      if(visiting.has(node)||depth>8)throw Error('Nested element references are not allowed.');
      visiting.add(node);let total=1;
      if(node.hasAttribute('href')){
        const value=node.getAttribute('href'),target=LOCAL_REF.test(value)?ids.get(value.slice(1)):null;
        if(!REFERRERS.has(node.localName)||!target)throw Error('The element has a broken internal reference.');
        if(node.localName==='use'){if(target.localName==='svg')throw Error('Nested element references are not allowed.');total+=weight(target,depth+1);}
        else if(!/^(?:linear|radial)Gradient$/.test(target.localName))throw Error('The element has a broken internal reference.');
      }
      for(const child of Array.from(node.childNodes||[]))total+=weight(child,depth);
      visiting.delete(node);cost.set(node,total);
      if(total>20000)throw Error('The element is too complex.');
      return total;
    }
    weight(root,0);
  }
  function sanitizeSVG(input,color='#32A6FF'){
    const source=String(input||'');
    if(!source||source.length>256000||/<!DOCTYPE|<!ENTITY/i.test(source))throw Error('The element contains unsupported SVG data.');
    const parser=new global.DOMParser(),doc=parser.parseFromString(source,'image/svg+xml');
    if(doc.getElementsByTagName('parsererror').length||!doc.documentElement||doc.documentElement.localName!=='svg')throw Error('The element is not a valid SVG image.');
    const root=doc.documentElement,view=(root.getAttribute('viewBox')||'').trim().split(/[ ,]+/).map(Number);
    if(view.length!==4||view.some(n=>!Number.isFinite(n))||view[2]<=0||view[3]<=0||view[2]/view[3]>20||view[3]/view[2]>20)throw Error('The element has unsupported dimensions.');
    let count=0;
    function clean(node){
      if(++count>3000)throw Error('The element is too complex.');
      if(!ELEMENTS.has(node.localName)||node.namespaceURI&&node.namespaceURI!==NS)throw Error('The element contains unsupported SVG content.');
      const attrs=[];
      for(const attribute of Array.from(node.attributes||[])){
        const name=attribute.name,value=attribute.value;
        if(name==='xmlns')continue;
        if(!ATTRS.has(name)||attribute.namespaceURI)throw Error('The element contains unsupported SVG attributes.');
        if(value.length>128000||/[<>\u0000-\u0008]/.test(value)||/javascript:|data:|https?:|@import|expression\s*\(/i.test(value))throw Error('External content is not allowed in an element.');
        if(/url\s*\(/i.test(value)&&!/^url\(#[a-zA-Z_][\w.-]*\)$/.test(value))throw Error('External SVG references are not allowed.');
        if(name==='href'&&!LOCAL_REF.test(value))throw Error('External SVG references are not allowed.');
        if(!valueAllowed(name,value))throw Error('The element contains unsupported SVG values.');
        attrs.push(name+'="'+escape(value.replace(/currentColor/g,colorValue(color)))+'"');
      }
      const children=[];
      for(const child of Array.from(node.childNodes||[])){
        if(child.nodeType===1)children.push(clean(child));
        else if(child.nodeType!==8&&String(child.nodeValue||'').trim())throw Error('The element contains unsupported text.');
      }
      return '<'+node.localName+(attrs.length?' '+attrs.join(' '):'')+'>'+children.join('')+'</'+node.localName+'>';
    }
    // Root size is normalized only after the same allowlist as every child.
    clean(root);checkReferences(root);root.setAttribute('width',String(Math.round(512*view[2]/Math.max(view[2],view[3]))));root.setAttribute('height',String(Math.round(512*view[3]/Math.max(view[2],view[3]))));root.setAttribute('fill',root.getAttribute('fill')||colorValue(color));
    count=0;
    const svg=clean(root).replace('<svg','<svg xmlns="'+NS+'"');
    return {svg,width:Number(root.getAttribute('width')),height:Number(root.getAttribute('height'))};
  }
  function abortError(){const error=Error('The element request was cancelled.');error.name='AbortError';return error;}
  async function request(url,{signal,fetch:fetcher=global.fetch}={}){
    if(signal?.aborted)throw abortError();
    const ctrl=new global.AbortController(),abort=()=>ctrl.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=global.setTimeout(abort,12000);
    try{
      const response=await fetcher(url,{signal:ctrl.signal,mode:'cors',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Object.assign(Error(response.status===429?'The online library is busy (429). Wait a minute, then try again.':'The online library is unavailable ('+response.status+'). Try again or use Shapes.'),{status:response.status});
      // Read at most 1 MB; an oversized reply is a deliberate failure, not a reason to try a mirror.
      const limit=1000000,tooMuch=()=>Object.assign(Error('The online library returned too much data.'),{status:413});
      if(Number(response.headers?.get?.('content-length'))>limit)throw tooMuch();
      let text;
      if(response.body?.getReader&&global.TextDecoder){
        const reader=response.body.getReader(),chunks=[];let size=0;
        try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>limit){try{await reader.cancel();}catch(_){}throw tooMuch();}chunks.push(next.value);}}
        finally{try{reader.releaseLock?.();}catch(_){}}
        const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
        text=new global.TextDecoder().decode(bytes);
      }else{text=await response.text();if(text.length>limit)throw tooMuch();}
      if(signal?.aborted)throw abortError();
      return text;
    }catch(error){if(signal?.aborted)throw abortError();if(error?.name==='AbortError')throw Error('The online library took too long to respond. Try again.');throw error;}
    finally{global.clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  // The public Iconify hosts mirror one another; a busy or failing host hands over to the next.
  async function iconify(path,options={}){
    let failure;
    for(const host of APIS){
      try{return await request(host+path,options);}
      catch(error){if(options.signal?.aborted||error?.name==='AbortError')throw error;failure=error;if(error?.status&&error.status!==429&&error.status<500)throw error;}
    }
    throw failure;
  }
  const icons=new Map(),number=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
  function remember(id,icon){icons.delete(id);icons.set(id,icon);if(icons.size>3000)icons.delete(icons.keys().next().value);}
  // One batched icon-data request per set replaces a request per tile; bodies are cached for the session.
  async function loadIcons(ids,{signal,fetch:fetcher}={}){
    const wanted=new Map();
    // Cached icons of this request move to the newest end first, so its own new icons cannot evict them.
    for(const id of new Set(ids)){if(icons.has(id)){remember(id,icons.get(id));continue;}const match=KEY.exec(String(id));if(!match||!Object.hasOwn(COLLECTIONS,match[1]))continue;if(!wanted.has(match[1]))wanted.set(match[1],[]);wanted.get(match[1]).push(match[2]);}
    const tasks=[];for(const [prefix,names] of wanted)for(let i=0;i<names.length;i+=40)tasks.push([prefix,names.slice(i,i+40)]);
    let next=0,failure=null;
    // Up to four sets load at once; one failing set leaves the others usable.
    const worker=async()=>{while(next<tasks.length){const [prefix,chunk]=tasks[next++];try{await loadChunk(prefix,chunk,{signal,fetch:fetcher});}catch(error){if(signal?.aborted||error?.name==='AbortError')throw error;failure=failure||error;}}};
    await Promise.all(Array.from({length:Math.min(4,tasks.length)},worker));
    const loaded=[...new Set(ids)].filter(id=>icons.has(id));
    if(failure&&!loaded.length)throw failure;
    return loaded;
  }
  async function loadChunk(prefix,chunk,options){
    const data=JSON.parse(await iconify('/'+prefix+'.json?'+new URLSearchParams({icons:chunk.join(',')}),options));
    if(!data||data.prefix!==prefix||!data.icons||typeof data.icons!=='object')throw Error('The online library returned invalid icon data.');
    for(const name of chunk){
      // Aliases name a parent icon and may add flips, quarter turns or their own box; the nearest alias wins.
      let current=name,alias={},depth=0;
      while(!Object.hasOwn(data.icons,current)&&data.aliases&&Object.hasOwn(data.aliases,current)&&depth++<6){const next=data.aliases[current]||{};alias={...next,...alias,rotate:(Number(alias.rotate)||0)+(Number(next.rotate)||0),hFlip:!!alias.hFlip!==!!next.hFlip,vFlip:!!alias.vFlip!==!!next.vFlip};current=next.parent;}
      const icon=Object.hasOwn(data.icons,current)?data.icons[current]:null;
      if(!icon||typeof icon.body!=='string'||!icon.body||icon.body.length>200000)continue;
      const pick=key=>number(alias[key],number(icon[key],number(data[key],key==='width'||key==='height'?16:0)));
      remember(prefix+':'+name,Object.freeze({body:icon.body,left:pick('left'),top:pick('top'),width:pick('width'),height:pick('height'),
        rotate:(Number(icon.rotate)||0)+(Number(alias.rotate)||0),hFlip:!!icon.hFlip!==!!alias.hFlip,vFlip:!!icon.vFlip!==!!alias.vFlip}));
    }
  }
  function iconSVG(id){
    const icon=icons.get(id);if(!icon)throw Error('This icon is not loaded. Select it again.');
    const {left,top,width,height}=icon,turns=((icon.rotate%4)+4)%4,cx=left+width/2,cy=top+height/2,transforms=[];
    if(turns)transforms.push('rotate('+turns*90+' '+cx+' '+cy+')');
    if(icon.hFlip||icon.vFlip)transforms.push('translate('+cx+' '+cy+') scale('+(icon.hFlip?-1:1)+' '+(icon.vFlip?-1:1)+') translate('+(-cx)+' '+(-cy)+')');
    const view=turns%2?[cx-height/2,cy-width/2,height,width]:[left,top,width,height];
    return '<svg xmlns="'+NS+'" width="512" height="512" viewBox="'+view.join(' ')+'">'+(transforms.length?'<g transform="'+transforms.join(' ')+'">'+icon.body+'</g>':icon.body)+'</svg>';
  }
  // Multicolour sets keep their own paints; black matches how a browser draws an unset currentColor.
  const tintFor=(record,color)=>record.palette?'#000000':color,SEARCH_MAX=128;
  function iconPreview(record,color){return sanitizeSVG(iconSVG(record.id),tintFor(record,color)).svg;}
  async function search(query,{signal,limit=64,kind='icons',noCredit=false,fetch:fetcher}={}){
    const term=String(query||'').trim().slice(0,80);
    if(term.length<2)return {records:[],more:false};
    // The public hosts return at most 128 search results and refuse offsets, so paging grows the limit to 128.
    const count=Math.max(32,Math.min(SEARCH_MAX,Math.floor(Number(limit))||64)),allowed=prefixes(kind,noCredit);
    if(!allowed.length)return {records:[],more:false};
    // Icon names hold ISO codes, so country names are matched here before the remote search.
    const local=kind==='flags'?REGIONS.filter(code=>regionMatches(code,term)).flatMap(code=>allowed.map(prefix=>prefix+':'+code+'-4x3')):[];
    let remote=[],served=count;
    try{
      const data=JSON.parse(await iconify('/search?'+new URLSearchParams({query:term,prefixes:allowed.join(','),limit:String(count)}),{signal,fetch:fetcher}));
      if(!Array.isArray(data.icons))throw Error('The online library returned an invalid search result.');
      remote=data.icons.slice(0,count);served=Number(data.limit)||count;
    }catch(error){if(!local.length||signal?.aborted||error?.name==='AbortError')throw error;}
    const found=[];
    for(const id of new Set([...local,...remote])){try{if(allowed.includes(String(id).split(':')[0]))found.push(onlineRecord(id));}catch(_){/* The remote response cannot expand the collection allowlist. */}}
    return {records:found,more:count<SEARCH_MAX&&served>=count&&remote.length>=count,limit:count};
  }
  async function createAsset(record,{color='#32A6FF',signal,fetch:fetcher,onProgress}={}){
    if(signal?.aborted)throw abortError();
    if(record?.kind==='photo'||record?.kind==='image'||record?.kind==='video'){
      if(!global.OpenLivePhotoLibrary)throw Error('The photo and image library is unavailable.');
      return global.OpenLivePhotoLibrary.createAsset(record,{signal,fetch:fetcher,onProgress});
    }
    const localRecord=byId.get(record?.id),item=localRecord||onlineRecord(record?.id);
    if(!localRecord&&!(await loadIcons([item.id],{signal,fetch:fetcher})).length)throw Error('This icon is no longer available. Search again.');
    if(signal?.aborted)throw abortError();
    const parsed=localRecord?sanitizeSVG(originalSVG(item,color),color):sanitizeSVG(iconSVG(item.id),tintFor(item,color));
    // Apache-2.0 4(b) and CC BY 4.0 3(a)(1)(B) ask modified files to say what changed; state it exactly.
    const icon=localRecord?null:icons.get(item.id),changes=localRecord?'':'Source optimised by Iconify. Modified by SHOWAVE: '+(item.palette?'original colours kept':'currentColor set to '+colorValue(color))+'; rendered at '+parsed.width+' x '+parsed.height+' px'+(icon&&(icon.rotate||icon.hFlip||icon.vFlip)?'; rotated or flipped as the set defines this name':'')+'.';
    const notice=item.name+' - '+item.source+'\n'+(item.sourceUrl?item.sourceUrl+'\n':'')+(item.brand?TRADEMARK+'\n':'')+(item.license.notice||'Original SHOWAVE artwork. Free to use in SHOWAVE compositions.')+(changes?'\n\n'+changes:'');
    const svg=parsed.svg.replace(/(<svg\b[^>]*>)/,'$1<metadata>'+escape(notice)+'</metadata>');
    const file=new global.File([svg],item.id.replace(':','-')+'.svg',{type:'image/svg+xml'});
    return {...item,...parsed,svg,file,adapted:!localRecord&&!item.palette};
  }
  function createSearchSession(){
    let generation=0,controller=null;
    return {cancel(){generation++;controller?.abort();controller=null;},async run(query,options={}){
      const own=++generation;controller?.abort();controller=new global.AbortController();
      try{const result=await search(query,{...options,signal:controller.signal});return own===generation?{...result,stale:false}:{stale:true};}
      catch(error){if(own!==generation)return {stale:true};throw error;}
    }};
  }
  // Credits. Hosts keep designAsset on Broadcast sources and Show clips for this session only, so the
  // panel also keeps a bounded ledger of what it inserted (session storage is memory-only in SHOWAVE).
  const LEDGER='showave.elements.credits.v1',LEDGER_MAX=300;
  const clip=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
  function https(value){try{const url=new global.URL(String(value));return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch(_){return '';}}
  // Show and the Broadcast iframe each load this file; the shared start keeps "this session" consistent.
  let sessionStart=Date.now();
  try{sessionStart=global.OpenLiveSessionPolicy?.shared?.('showave-elements-session-start-v1',()=>({at:Date.now()}))?.at||sessionStart;}catch(_){}
  function creditEntry(value){
    if(!value||typeof value!=='object')return null;
    const key=clip(value.key||value.id,200),license=value.license&&typeof value.license==='object'?value.license:{},title=clip(license.title,80);
    if(!key||/^(?:showave|user):/.test(key))return null;
    // Icon names and adaptation follow from the set itself, because hosts keep neither on their sources.
    const set=KEY.exec(key),collection=set&&Object.hasOwn(COLLECTIONS,set[1])?COLLECTIONS[set[1]]:null;
    return Object.freeze({key,name:collection?iconName(collection,set[2]):clip(value.name,160)||key,source:clip(value.source,120),author:clip(value.author,300),sourceUrl:https(value.sourceUrl),
      license:Object.freeze({title,url:https(license.url),spdx:clip(license.spdx,60),credit:license.credit===true||license.credit!==false&&/^CC BY/i.test(title),
        shareAlike:license.shareAlike===true||/BY-SA/i.test(title),creditLine:clip(license.creditLine,400)}),
      adapted:value.adapted===true||!!(collection&&!collection.palette),inUse:value.inUse===true,inFiles:value.inFiles===true,at:clip(value.at,40)});
  }
  function readLedger(){try{const list=JSON.parse(global.localStorage?.getItem(LEDGER)||'[]');return Array.isArray(list)?list.slice(-LEDGER_MAX).map(creditEntry).filter(Boolean):[];}catch(_){return [];}}
  function recordCredit(asset){
    const entry=creditEntry({...asset,key:asset?.id,at:new Date().toISOString()});if(!entry)return false;
    try{global.localStorage?.setItem(LEDGER,JSON.stringify([...readLedger().filter(item=>item.key!==entry.key),entry].slice(-LEDGER_MAX)));return true;}catch(_){return false;}
  }
  function liveCredits(){
    // Broadcast runs in an iframe of the Show window; read whichever realms are reachable, never assume one.
    const realms=new Set([global]),found=new Map();
    try{if(global.parent&&global.parent!==global)realms.add(global.parent);}catch(_){}
    try{for(let i=0;i<Math.min(global.frames?.length||0,12);i++)realms.add(global.frames[i]);}catch(_){}
    for(const realm of realms){
      try{const studio=realm.OpenLiveStudio;studio?.sources?.forEach?.((owner,id)=>{const asset=owner?.config?.designAsset;if(!asset)return;let usage=null;try{usage=studio.sourceUsage?.(id);}catch(_){}
        const entry=creditEntry({...asset,key:asset.id,name:asset.name||owner.label,inUse:!!(usage?.sceneIds?.length||usage?.programme)});if(entry)found.set(entry.key,entry);});}catch(_){}
      // A Show clip in Files may never reach a Clip Slot, so it is reported as in Files, not in use.
      try{const clips=realm.ArenaMedia?.all?.();if(Array.isArray(clips))for(const item of clips){const asset=item?.designAsset;if(!asset)continue;const entry=creditEntry({...asset,key:asset.id,name:asset.name||item.name,inFiles:true});if(entry&&!found.get(entry.key)?.inUse)found.set(entry.key,entry);}}catch(_){}
    }
    return [...found.values()];
  }
  // The ledger owns names, licences and adaptation; live host data only adds where an element is now.
  function creditList(){
    const merged=new Map(readLedger().map(entry=>[entry.key,entry]));
    for(const entry of liveCredits()){const previous=merged.get(entry.key);merged.set(entry.key,previous?Object.freeze({...previous,inUse:previous.inUse||entry.inUse,inFiles:previous.inFiles||entry.inFiles,adapted:previous.adapted||entry.adapted}):entry);}
    const order=entry=>(entry.inUse?4:0)+(entry.inFiles?2:0)+(entry.current?1:0);
    return [...merged.values()].map(entry=>Object.freeze({...entry,current:entry.inUse||entry.inFiles||Date.parse(entry.at)>=sessionStart}))
      .sort((a,b)=>order(b)-order(a)||String(b.at).localeCompare(String(a.at)));
  }
  function clearLedger(){try{global.localStorage?.removeItem(LEDGER);return true;}catch(_){return false;}}
  function creditsText(entries=creditList().filter(entry=>entry.current)){
    const line=entry=>'"'+entry.name+'"'+(entry.author?' by '+entry.author:'')+(entry.source?', '+entry.source:'')+(entry.license.title?'. Licence: '+entry.license.title+(entry.license.url?' '+entry.license.url:''):'')+(entry.sourceUrl?'. Source: '+entry.sourceUrl:'')+(entry.adapted&&entry.license.credit?'. Adapted (colour changed).':'.');
    // Icon sets ask for one credit per set; individual works such as photos are credited one by one.
    const section=list=>{const sets=new Map(),rest=[];for(const entry of list){const prefix=KEY.exec(entry.key)?.[1];if(prefix&&Object.hasOwn(COLLECTIONS,prefix)){if(!sets.has(prefix))sets.set(prefix,[]);sets.get(prefix).push(entry);}else rest.push(entry);}
      // A CC BY credit must link the licence itself, not only name it.
      return [...[...sets].map(([prefix,items])=>{const licence=LICENSES[COLLECTIONS[prefix].spdx];return (items[0].license.creditLine||COLLECTIONS[prefix].name)+(licence.credit?' ('+licence.url+')':'')+': '+items.map(item=>item.name).join(', ')+(items.some(item=>item.adapted)&&licence.credit?' (adapted)':'')+'.';}),...rest.map(line)];};
    const required=entries.filter(entry=>entry.license.credit),other=entries.filter(entry=>!entry.license.credit);
    if(!entries.length)return '';
    return ['Credits',...section(required).map(text=>'- '+text),...(other.length?['','Also used (no credit required):',...section(other).map(text=>'- '+text)]:[])].join('\n');
  }
  function wrapText(context,text,width){const words=String(text).split(' '),lines=[];let current='';for(const word of words){const next=current?current+' '+word:word;if(current&&context.measureText(next).width>width){lines.push(current);current=word;}else current=next;}if(current)lines.push(current);return lines;}
  async function creditsCard(entries,doc=global.document){
    // On-screen works come first; icon sets take one line each, as in the copied text.
    const required=entries.filter(entry=>entry.license.credit&&entry.current!==false);
    if(!required.length)throw Error('No element added this session needs an on-screen credit.');
    const canvas=doc?.createElement?.('canvas'),context=canvas?.getContext?.('2d');
    if(!context||typeof canvas.toBlob!=='function')throw Error('This window cannot draw a credits card. Copy the credits instead.');
    const width=1600,pad=56,font='"Segoe UI",system-ui,-apple-system,Arial,sans-serif';canvas.width=width;canvas.height=200;context.font='30px '+font;
    const sets=new Map(),items=[];
    for(const entry of required){const prefix=KEY.exec(entry.key)?.[1];if(prefix&&Object.hasOwn(COLLECTIONS,prefix)){if(!sets.has(prefix)){sets.set(prefix,[]);items.push({set:prefix});}sets.get(prefix).push(entry);}else items.push({entry});}
    const texts=items.map(({set,entry})=>set?(sets.get(set)[0].license.creditLine||COLLECTIONS[set].name)+(sets.get(set).some(item=>item.adapted)?', adapted':''):'"'+entry.name+'"'+(entry.author?' by '+entry.author:'')+(entry.source?' ('+entry.source+')':'')+', '+entry.license.title+(entry.adapted?', adapted':''));
    let lines=[],shown=0;
    for(const text of texts){const wrapped=wrapText(context,text,width-pad*2);if(lines.length+wrapped.length>11)break;lines.push(...wrapped);shown++;}
    if(shown<texts.length)lines.push('+ '+(texts.length-shown)+' more credit'+(texts.length-shown===1?'':'s')+' in the description');
    canvas.height=pad*2+60+lines.length*44;context.font='30px '+font;
    context.fillStyle='rgba(12,12,12,.78)';context.beginPath();context.roundRect?context.roundRect(0,0,width,canvas.height,24):context.rect(0,0,width,canvas.height);context.fill();
    context.fillStyle='#ffffff';context.textBaseline='top';context.font='600 38px '+font;context.fillText('Credits',pad,pad);context.font='30px '+font;
    lines.forEach((text,index)=>context.fillText(text,pad,pad+64+index*44));
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('The credits card could not be drawn.')),'image/png'));
    return {id:'showave:credits-card',name:'Credits card',category:'Broadcast',source:'SHOWAVE',author:'SHOWAVE',sourceUrl:'',
      license:Object.freeze({title:'Original SHOWAVE element',url:'',spdx:'LicenseRef-SHOWAVE-Original',credit:false,shareAlike:false}),
      file:new global.File([blob],'showave-credits.png',{type:'image/png'}),width,height:canvas.height};
  }
  const TABS=[['builtin','Shapes'],['graphics','Graphics'],['stickers','Stickers'],['photos','Photos'],['videos','Videos'],['images','My Images']];
  const CHIPS=Object.freeze({builtin:['All','Shapes','Arrows','Lines','Badges','Frames','Decorations','Broadcast'].map(name=>[name,name]),
    graphics:[['icons','Icons'],['colour','Colour icons'],['illustrations','Illustrations']],stickers:[['emoji','Emoji'],['flags','Flags']]});
  const IDEAS=Object.freeze({photos:['Stage lighting','People clapping','Crowd','Portrait','City','Nature'],illustrations:['Celebration','Music','Microphone','Africa map','Trophy','Church'],
    videos:['Fireworks','Crowd','Clouds','Ocean waves','City night','Rain']});
  const PLACEHOLDERS=Object.freeze({builtin:'Search elements',icons:'Search icons (camera, music, church…)',colour:'Search colour icons',illustrations:'Search illustrations (music, trophy…)',
    emoji:'Search emoji (party, heart…)',flags:'Search flags by country',photos:'Search real photos (people, stage lights…)',videos:'Search videos (fireworks, crowd…)',images:'Search your images by filename'});
  const minutes=seconds=>{const total=Math.max(0,Math.round(Number(seconds)||0));return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');};
  const megabytes=bytes=>(Number(bytes)/1048576).toFixed(Number(bytes)<10485760?1:0);
  let active=null;
  function open(options={}){
    if(typeof options.onInsert!=='function')throw Error('An element insertion target is required.');
    active?.close();
    const doc=options.document||global.document,searchSession=createSearchSession(),photos=global.OpenLivePhotoLibrary,
      photoSearch=photos?.createSearchSession(),catalogue=options.catalogue||photos?.getCatalogue();
    let closed=false,selected=null,source='builtin',category='All',results=[],hasMore=false,photoOffset=0,iconLimit=64,noCredit=false,creditsOpen=false,shownTerm='',
      assetGeneration=0,searchGeneration=0,previewURL=null,selectedAsset=null,prepareController=null,operationController=null,uploadController=null,dataController=null,searching=false;
    const kinds={graphics:'icons',stickers:'emoji'};
    const urls=new Set(),listeners=[],tokens=new Map();let dragToken=null;
    const element=(tag,className,text)=>{const el=doc.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;};
    const listen=(node,type,callback,config)=>{node.addEventListener(type,callback,config);listeners.push(()=>node.removeEventListener(type,callback,config));};
    const button=(text,className='')=>{const el=element('button',className,text);el.type='button';return el;};
    const view=()=>source==='graphics'||source==='stickers'?kinds[source]:source;
    const iconKind=()=>Object.hasOwn(KINDS,view())?view():'';
    const commonsMode=()=>['photos','videos','illustrations'].includes(view())?view():'';
    const remote=()=>!!(iconKind()||commonsMode());
    const panel=element('section','ol-design-library');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','false');panel.setAttribute('aria-label',options.title||'Elements library');
    const header=element('div','ol-design-library-header'),coverImage=element('img','ol-design-library-cover'),brand=element('img','ol-design-library-brand'),heading=element('div','ol-design-library-heading'),title=element('strong','',options.title||'Elements');
    coverImage.alt='';coverImage.src='assets/brand/showave-splash-default-1.jpg';brand.alt='SHOWAVE';brand.src='assets/brand/showave-lockup.svg';
    heading.append(title,element('span','','Shapes, graphics, stickers, photos, videos & your own images'));header.append(coverImage,brand,heading);
    const close=button('','ol-design-library-close');close.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';close.setAttribute('aria-label','Close elements library');header.append(close);
    const coverToggle=button('','ol-design-library-cover-toggle');coverToggle.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>';coverToggle.setAttribute('aria-label','Hide cover');coverToggle.setAttribute('aria-expanded','true');coverToggle.title='Hide cover to make more room for elements';header.append(coverToggle);
    function collapseCover(collapsed=true){panel.dataset.coverCollapsed=String(collapsed);coverToggle.setAttribute('aria-expanded',String(!collapsed));coverToggle.setAttribute('aria-label',collapsed?'Show cover':'Hide cover');coverToggle.title=collapsed?'Show cover':'Hide cover to make more room for elements';}
    listen(coverToggle,'click',()=>collapseCover(panel.dataset.coverCollapsed!=='true'));
    // Use the same saved cover in Show and in the retained Broadcast iframe.
    // The cover service owns its URL; this view only subscribes while open.
    let homeCover=global.OpenLiveSplashCover;
    try{homeCover=homeCover||global.parent?.OpenLiveSplashCover;}catch(_){}
    if(homeCover?.get){const updateCover=value=>{if(!closed)coverImage.src=value?.custom&&value.url?value.url:'assets/brand/showave-splash-default-1.jpg';};updateCover(homeCover.get());if(homeCover.subscribe)listeners.push(homeCover.subscribe(updateCover));}
    const body=element('div','ol-design-library-body');
    const tabs=element('div','ol-design-library-tabs'),tabButtons=new Map();tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Element libraries');
    for(const [key,label] of TABS){
      const tab=button(label);tab.dataset.librarySource=key;tab.id='ol-design-library-tab-'+key;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','ol-design-library-grid');tabButtons.set(key,tab);tabs.append(tab);
    }
    const form=element('form','ol-design-library-search'),input=element('input');input.type='search';input.placeholder='Search elements';input.maxLength=80;input.setAttribute('aria-label','Search elements');
    const searchButton=button('Search');searchButton.type='submit';form.append(input,searchButton);
    const upload=element('div','ol-design-library-upload'),uploadButton=button('＋ Upload images'),uploadInput=element('input');
    uploadInput.type='file';uploadInput.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';uploadInput.multiple=true;uploadInput.hidden=true;
    uploadInput.setAttribute('aria-label','Upload your images');
    const storageNote=element('span','','Only images you choose are added.');upload.append(uploadButton,uploadInput,storageNote);upload.hidden=true;
    const suggestions=element('div','ol-design-library-suggestions');suggestions.setAttribute('role','group');suggestions.setAttribute('aria-label','Search ideas');suggestions.hidden=true;
    const filters=element('div','ol-design-library-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Element types');
    const creditToggle=button('No credit needed','ol-design-library-credit-filter');creditToggle.setAttribute('aria-pressed','false');creditToggle.title='Show only elements whose licence needs no on-screen credit';
    const grid=element('div','ol-design-library-grid');grid.id='ol-design-library-grid';grid.setAttribute('role','tabpanel');
    const more=button('Show more results','ol-design-library-more');more.hidden=true;
    const credits=element('div','ol-design-library-credits');credits.id='ol-design-library-credits';credits.hidden=true;credits.setAttribute('role','region');credits.setAttribute('aria-label','Credits for elements used');
    const details=element('div','ol-design-library-details'),preview=element('div','ol-design-library-preview'),image=element('img');image.alt='';preview.append(image);
    const info=element('div','ol-design-library-info'),name=element('strong','','Choose an element'),credit=element('span','','Shapes work offline.'),rights=element('div','ol-design-library-rights'),license=element('a'),sourceLink=element('a'),terms=element('span','ol-design-library-terms');
    for(const link of [license,sourceLink]){link.target='_blank';link.rel='noopener noreferrer';link.hidden=true;rights.append(link);}sourceLink.textContent='Source & attribution';
    info.append(name,credit,rights,terms);
    const colorLabel=element('label','ol-design-library-color','Color'),color=element('input');color.type='color';color.value=colorValue(options.color);color.setAttribute('aria-label','Element color');colorLabel.append(color);
    const remove=button('Remove','ol-design-library-remove');remove.dataset.designAction='remove';remove.title='Remove this image from My Images. Sources already added stay in the scene.';remove.hidden=true;
    details.append(preview,info,colorLabel,remove);
    const guidance=element('p','ol-design-library-guidance',options.dropTarget?'Drag to canvas or click Add. Resize with the handles. Use Sources to select overlapping layers; Alt-click cycles them.':'Click Add to Files, then drag the image to a Clip Slot.');
    const imageHint=element('p','ol-design-library-image-hint','PNG / JPEG / WebP · under 16 MB. Transparent PNG and WebP keep transparency. Photos retain their background.');imageHint.hidden=true;
    const footer=element('footer','ol-design-library-footer'),status=element('div','ol-design-library-status','Choose an element to add.'),actions=element('div','ol-design-library-actions'),insert=button(options.insertLabel||'Add element','ol-design-library-insert'),background=button('Add as background'),cancel=button('Cancel'),creditsButton=button('Credits','ol-design-library-credits-button');
    insert.dataset.designAction='insert';background.dataset.designAction='background';cancel.dataset.designAction='cancel';creditsButton.dataset.designAction='credits';background.title='Fill the canvas behind the other layers';background.hidden=options.supportsBackground===false;cancel.hidden=true;
    creditsButton.title='Credits and licences for the elements you have used';creditsButton.setAttribute('aria-expanded','false');creditsButton.setAttribute('aria-controls','ol-design-library-credits');
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');actions.append(creditsButton,cancel,insert,background);footer.append(status,actions);
    body.append(tabs,form,upload,filters,suggestions,grid,more,credits,imageHint,guidance);details.hidden=true;footer.replaceChildren(details,status,actions);
    panel.append(header,body,footer);doc.body.append(panel);
    function report(message,error=false){if(closed)return;status.textContent=message;status.dataset.error=String(error);}
    const busy=()=>!!operationController||!!uploadController;
    const isVideo=item=>item?.kind==='video';
    function sync(){
      if(closed)return;
      const working=busy(),preparing=!!prepareController;panel.setAttribute('aria-busy',String(working||preparing||searching));
      insert.disabled=working||preparing||!selected||!selectedAsset&&!isVideo(selected)||creditsOpen;
      background.disabled=insert.disabled||isVideo(selected);background.title=isVideo(selected)?'Videos are added as a media source; use the source transform to fill the canvas.':'Fill the canvas behind the other layers';
      cancel.hidden=!working&&!preparing&&!searching;remove.disabled=working||!selected||selected.kind!=='image';
      uploadButton.disabled=working;input.disabled=working;searchButton.disabled=working||searching;color.disabled=working;creditsButton.disabled=working;
      for(const tab of tabButtons.values())tab.disabled=working;
      for(const child of filters.children)child.disabled=working;
      for(const child of suggestions.children)child.disabled=working||searching;
      more.disabled=working||searching;
    }
    function objectURL(value){const blob=typeof value==='string'?new global.Blob([value],{type:'image/svg+xml'}):value;const url=global.URL.createObjectURL(blob);urls.add(url);return url;}
    function releaseURL(url){if(url){global.URL.revokeObjectURL(url);urls.delete(url);}}
    function thumbnail(item){
      if(item.kind==='photo'||item.kind==='video')return item.thumbnail;
      if(item.kind==='image')return objectURL(item.file);
      if(byId.has(item.id))return objectURL(originalSVG(item,color.value));
      try{return icons.has(item.id)?objectURL(iconPreview(item,color.value)):'';}catch(_){return '';}
    }
    function describe(item){
      if(!item)return '';
      const parts=[];
      if(item.license?.credit)parts.push('Credit required'+(item.license.shareAlike?' (ShareAlike)':'')+'. Use Credits to copy it for your description.');
      else if(item.kind!=='image'&&item.source!=='SHOWAVE')parts.push('No on-screen credit required'+(item.kind?'.':'; the licence notice stays inside the file.'));
      if(item.brand)parts.push(TRADEMARK);
      if(item.group==='flags')parts.push('Some countries restrict commercial use of national flags and emblems.');
      if(item.restrictions)parts.push(item.restrictions);
      if(isVideo(item))parts.push('Downloads as WebM when added'+(Number.isFinite(item.duration)?' ('+minutes(item.duration)+')':'')+'.');
      return parts.join(' ');
    }
    function setSelected(item){
      if(busy()||closed)return;
      prepareController?.abort();prepareController=null;
      selected=item;selectedAsset=null;const own=++assetGeneration;
      details.hidden=!item;if(item)collapseCover();
      for(const tile of grid.children)tile.setAttribute('aria-pressed',String(tile.dataset.id===item?.id));
      image.removeAttribute('src');releaseURL(previewURL);previewURL=null;
      name.textContent=item?.name||'Choose an element';name.title=item?.name||'';credit.textContent=item?item.source+' · '+item.author:'Shapes work offline.';credit.title=credit.textContent;
      license.hidden=!item?.license.url;license.textContent=item?.license.title||'';
      if(item?.license.url)license.href=item.license.url;else license.removeAttribute('href');
      sourceLink.hidden=!item?.sourceUrl;if(item?.sourceUrl)sourceLink.href=item.sourceUrl;else sourceLink.removeAttribute('href');
      terms.textContent=describe(item);terms.hidden=!terms.textContent;
      colorLabel.hidden=!!item?.kind||!!item?.palette;remove.hidden=item?.kind!=='image';imageHint.hidden=!item?.kind;sync();
      if(!item)return Promise.resolve(null);
      // A video is only downloaded when it is added; its poster frame stands in for the preview.
      if(isVideo(item)){if(item.thumbnail)image.src=item.thumbnail;report(item.name+' · '+item.license.title+(Number.isFinite(item.duration)?' · '+minutes(item.duration):''));return Promise.resolve(null);}
      const controller=new global.AbortController();prepareController=controller;sync();
      report('Preparing '+item.name+'…');
      return createAsset(item,{color:color.value,signal:controller.signal,fetch:options.fetch}).then(asset=>{
        if(closed||own!==assetGeneration)return;
        selectedAsset=asset;previewURL=objectURL(asset.file);image.src=previewURL;
        report(item.name+' · '+item.license.title);
        return asset;
      }).catch(error=>{if(!closed&&own===assetGeneration)report(error?.name==='AbortError'?'Preparation cancelled. Select the image to try again.':error.message||'This element could not be prepared.',error?.name!=='AbortError');})
        .finally(()=>{if(prepareController===controller){prepareController=null;sync();}});
    }
    const MIME='application/x-showave-design-element';
    function emptyText(){
      const here=view();
      if(here==='builtin')return 'No matching elements. Try a shorter search.';
      if(here==='images')return 'Upload your own images, then search them by filename.';
      if(iconKind())return noCredit?'No matching '+KINDS[here].toLowerCase()+' without a credit requirement. Turn off No credit needed or try another word.':'Search '+KINDS[here].toLowerCase()+' such as camera, music or celebration.';
      return 'Search Wikimedia Commons '+here+', such as '+IDEAS[here].slice(0,2).join(' or ').toLowerCase()+'.';
    }
    function render(items){
      for(const child of grid.children){const img=child.querySelector('img');if(img?.src?.startsWith('blob:'))releaseURL(img.src);}
      grid.replaceChildren();
      if(!items.length)grid.append(element('div','ol-design-library-empty',emptyText()));
      for(const item of items){
        const tile=button('','ol-design-library-item'),img=element('img'),label=element('span','',item.name);tile.dataset.id=item.id;tile.title=item.name+' · '+item.source+(item.license?.credit?' · credit required':'');tile.setAttribute('aria-label',tile.title);tile.setAttribute('aria-pressed',String(selected?.id===item.id));
        img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';const src=thumbnail(item);if(src)img.src=src;tile.append(img,label);
        if(item.license?.credit){const badge=element('span','ol-design-library-badge','CC');badge.title='Credit required · '+item.license.title;tile.append(badge);}
        if(item.brand){const badge=element('span','ol-design-library-badge ol-design-library-tm','TM');badge.title=TRADEMARK;tile.append(badge);}
        if(isVideo(item)&&Number.isFinite(item.duration))tile.append(element('span','ol-design-library-badge ol-design-library-duration',minutes(item.duration)));
        if(item.kind)tile.classList.toggle('ol-design-library-image-item',true);
        tile.addEventListener('click',()=>setSelected(item));
        tile.draggable=!!options.dropTarget;
        tile.addEventListener('dragstart',event=>{
          if(busy()||closed||!options.dropTarget?.isConnected){event.preventDefault();return;}
          tokens.clear();dragToken=global.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)+Date.now();tokens.set(dragToken,item);
          event.dataTransfer.setData(MIME,dragToken);event.dataTransfer.effectAllowed='copy';
        });
        tile.addEventListener('dragend',()=>{tokens.clear();dragToken=null;options.dropTarget?.classList.remove('ol-design-drop-active');});grid.append(tile);
      }
      grid.classList.toggle('has-images',['photos','videos','illustrations','images'].includes(view()));
      more.hidden=!remote()||!hasMore;sync();
    }
    // Chips are rebuilt only when their set changes, so a pressed chip keeps keyboard focus (and Escape works).
    let filterKey=null,ideaKey=null;
    function chips(){
      const current=source==='builtin'?category:kinds[source],mode=commonsMode();
      if(filterKey!==source){
        filterKey=source;const nodes=[];
        for(const [value,label] of CHIPS[source]||[]){
          const chip=button(label);chip.dataset.chip=value;
          chip.addEventListener('click',()=>{if(busy()||closed)return;if(source==='builtin'){category=value;refresh();return;}if(kinds[source]===value)return;kinds[source]=value;changeView();});
          nodes.push(chip);
        }
        if(source!=='builtin'&&source!=='images')nodes.push(creditToggle);
        filters.replaceChildren(...nodes);filters.hidden=!nodes.length;
      }
      for(const chip of filters.children)if(chip!==creditToggle)chip.setAttribute('aria-pressed',String(chip.dataset.chip===current));
      creditToggle.setAttribute('aria-pressed',String(noCredit));
      if(ideaKey!==mode){
        ideaKey=mode;const ideas=[];
        for(const term of IDEAS[mode]||[]){const chip=button(term);chip.addEventListener('click',()=>{if(busy())return;input.value=term;runSearch();});ideas.push(chip);}
        suggestions.replaceChildren(...ideas);suggestions.hidden=!ideas.length;
      }
    }
    function creditCount(){const used=readLedger().filter(entry=>entry.license.credit&&Date.parse(entry.at)>=sessionStart).length;creditsButton.textContent=used?'Credits ('+used+')':'Credits';}
    function refresh(){
      if(closed)return;
      for(const [key,tab] of tabButtons){tab.setAttribute('aria-selected',String(source===key));tab.tabIndex=source===key?0:-1;}
      grid.setAttribute('aria-labelledby',tabButtons.get(source).id);
      const here=view();chips();
      searchButton.hidden=!remote();upload.hidden=source!=='images';
      colorLabel.hidden=['photos','videos','illustrations','images'].includes(here)||!!selected?.kind||!!selected?.palette;imageHint.hidden=!['photos','illustrations','images'].includes(here)&&!selected?.kind||isVideo(selected);
      input.placeholder=PLACEHOLDERS[here]||'Search elements';
      if(catalogue){const saved=catalogue.status();storageNote.textContent=saved.persistent?'Saved in this browser · '+saved.count+' / 60 images':saved.reason||'Images stay in this session.';storageNote.title=storageNote.textContent;}
      creditCount();
      render(source==='builtin'?local(input.value,category):source==='images'?catalogue?.list(input.value)||[]:results);
    }
    function beginData(){dataController?.abort();dataController=new global.AbortController();return dataController;}
    // Show more pages the term behind the results on screen, whatever the search box now holds.
    async function runSearch(expanded=false,idea=''){
      if(!remote()||busy()||closed||expanded&&!shownTerm)return;
      const kind=iconKind(),mode=commonsMode(),here=view(),own=++searchGeneration,term=expanded?shownTerm:String(idea||input.value||'').trim();
      searchSession.cancel();photoSearch?.cancel();
      if(mode&&!photoSearch){report('The photo library is unavailable. Use My Images or Shapes.',true);return;}
      if(term.length<2&&mode){if(!idea)return runSearch(false,IDEAS[mode][0]);return;}
      const data=beginData();searching=true;sync();
      try{
        if(kind&&term.length<2){
          const list=featured(kind,noCredit);results=list;shownTerm='';hasMore=false;iconLimit=64;refresh();report('Loading popular '+KINDS[kind].toLowerCase()+'…');
          await loadIcons(list.map(item=>item.id),{signal:data.signal,fetch:options.fetch});
          // Typing meanwhile must not leave the popular tiles without artwork.
          if(closed||view()!==here||results!==list)return;
          refresh();if(own===searchGeneration)report('Popular '+KINDS[kind].toLowerCase()+' · type to search '+prefixes(kind,noCredit).length+' open sets.');return;
        }
        report(kind?'Searching '+KINDS[kind].toLowerCase()+'…':'Searching Wikimedia Commons '+mode+'…');
        if(kind){
          iconLimit=expanded?Math.min(SEARCH_MAX,iconLimit+64):64;
          const result=await searchSession.run(term,{fetch:options.fetch,limit:iconLimit,kind,noCredit});
          if(closed||result.stale||own!==searchGeneration||view()!==here)return;
          await loadIcons(result.records.map(item=>item.id),{signal:data.signal,fetch:options.fetch});
          if(closed||own!==searchGeneration||view()!==here)return;
          results=result.records.filter(item=>icons.has(item.id));hasMore=result.more;
        }else{
          const result=await photoSearch.run(term,{fetch:options.fetch,offset:expanded?photoOffset:0,mode});
          if(closed||result.stale||own!==searchGeneration||view()!==here)return;
          const found=noCredit?result.records.filter(item=>!item.license?.credit):result.records;
          results=expanded?[...new Map([...results,...found].map(item=>[item.id,item])).values()]:found;photoOffset=result.offset;hasMore=result.more;
        }
        if(!expanded)shownTerm=term;
        refresh();
        const count=results.length,label=kind?KINDS[kind].toLowerCase():mode;
        report(count?(idea?'Ideas: '+idea+'. Search for anything. ':'')+count+' '+label+(kind?' from '+prefixes(kind,noCredit).length+' open sets.':' from Wikimedia Commons. Creator and licence are shown when you select one.'):'No matching '+label+(noCredit?' without a credit requirement':'')+'. Try another search.');
      }catch(error){if(!closed&&own===searchGeneration&&view()===here){hasMore=false;refresh();report(error?.name==='AbortError'?'Search cancelled.':error.message||'Cannot reach the library. Shapes and My Images remain available.',error?.name!=='AbortError');}}
      finally{if(own===searchGeneration){searching=false;sync();}}
    }
    function changeView(){
      if(busy()||closed)return;collapseCover();searchGeneration++;searchSession.cancel();photoSearch?.cancel();dataController?.abort();searching=false;setSelected(null);
      results=[];hasMore=false;photoOffset=0;iconLimit=64;shownTerm='';refresh();
      const here=view();
      report(here==='builtin'?'Original SHOWAVE shapes and broadcast graphics · available offline':here==='images'?'Upload only the images you choose. PNG and WebP transparency is preserved.':'Loading '+(KINDS[here]||here).toLowerCase()+'…');
      if(remote())runSearch();
    }
    function changeSource(value){if(busy()||closed||!tabButtons.has(value))return;showCredits(false);source=value;changeView();}
    for(const [key,tab] of tabButtons)listen(tab,'click',()=>changeSource(key));
    listen(tabs,'keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||busy())return;event.preventDefault();const keys=[...tabButtons.keys()],at=keys.indexOf(source),key=keys[event.key==='Home'?0:event.key==='End'?keys.length-1:(at+(event.key==='ArrowRight'?1:-1)+keys.length)%keys.length];changeSource(key);tabButtons.get(key).focus();});
    listen(creditToggle,'click',()=>{if(busy()||closed)return;noCredit=!noCredit;creditToggle.setAttribute('aria-pressed',String(noCredit));searchGeneration++;results=[];hasMore=false;shownTerm='';refresh();runSearch();});
    listen(input,'input',()=>{collapseCover();if(source==='builtin'||source==='images')refresh();else{searchGeneration++;searchSession.cancel();photoSearch?.cancel();searching=false;hasMore=false;more.hidden=true;report('Press Search or Enter to find '+(KINDS[view()]||view()).toLowerCase()+'.');sync();}});
    listen(form,'submit',event=>{event.preventDefault();if(remote())runSearch();else refresh();});
    listen(more,'click',()=>{if(!more.hidden)runSearch(true);});
    listen(color,'input',()=>{refresh();if(selected)setSelected(selected);});
    function cancelTask(){
      searchGeneration++;searchSession.cancel();photoSearch?.cancel();dataController?.abort();searching=false;assetGeneration++;
      prepareController?.abort();prepareController=null;operationController?.abort();uploadController?.abort();
      if(!busy())sync();report('Cancelled. Already added images and layers are kept.');
    }
    async function add(item=selected,mode='element',point=null,prebuilt=null){
      if(closed||busy()||!item||mode==='background'&&(options.supportsBackground===false||isVideo(item)))return;
      const cached=prebuilt||(selected?.id===item.id?selectedAsset:null);prepareController?.abort();prepareController=null;assetGeneration++;
      const controller=new global.AbortController();operationController=controller;sync();report('Adding '+item.name+'…');
      try{
        const progress=({loaded,total}={})=>{if(!closed&&operationController===controller)report('Downloading '+item.name+' · '+megabytes(loaded)+(total?' / '+megabytes(total):'')+' MB…');};
        const asset=cached||await createAsset(item,{color:color.value,signal:controller.signal,fetch:options.fetch,onProgress:progress});
        if(controller.signal.aborted||closed)throw abortError();
        if(isVideo(item))report('Adding '+item.name+' to '+(options.dropTarget?'Preview':'Files')+'…');
        const result=await options.onInsert(asset,{mode,point,signal:controller.signal});
        if(controller.signal.aborted||closed)throw abortError();
        if(result===false)throw Error('The element was not added. Choose a target and try again.');
        if(!prebuilt)recordCredit(asset);
        report(asset.name+(mode==='background'?' added as a background.':' added.')+(asset.license?.credit?' Credit required: see Credits.':'')+(asset.brand?' '+TRADEMARK:''));
        if(creditsOpen)buildCredits();creditCount();
      }catch(error){if(!closed)report(controller.signal.aborted||error?.name==='AbortError'?'Adding cancelled. Already committed layers are kept.':error.message||'The element could not be added. Please try again.',!controller.signal.aborted&&error?.name!=='AbortError');}
      finally{if(operationController===controller){operationController=null;sync();}}
    }
    function buildCredits(){
      // Rebuilding the view keeps focus on the action the operator just used.
      let focused='';try{if(doc.activeElement&&credits.contains?.(doc.activeElement))focused=doc.activeElement.textContent;}catch(_){}
      const entries=creditList(),current=entries.filter(entry=>entry.current),text=creditsText(current),list=element('div','ol-design-library-credit-list'),rows=[];
      list.setAttribute('role','list');
      const where=entry=>entry.inUse?' · In use':entry.inFiles?' · In Files':entry.current?' · Added this session':' · Earlier'+(Date.parse(entry.at)?' ('+new Date(entry.at).toLocaleDateString()+')':'');
      for(const entry of [...entries].sort((a,b)=>Number(b.current)-Number(a.current)||Number(b.license.credit)-Number(a.license.credit))){
        const row=element('div','ol-design-library-credit-row'),top=element('strong','',entry.name),meta=element('span','',[entry.source,entry.author].filter(Boolean).join(' · ')),flags=element('span','ol-design-library-credit-flags',(entry.license.credit?'Credit required':'No credit needed')+(entry.license.title?' · '+entry.license.title:'')+where(entry));
        row.setAttribute('role','listitem');row.append(top,meta,flags);
        if(entry.license.url){const link=element('a','',entry.license.title||'Licence');link.href=entry.license.url;link.target='_blank';link.rel='noopener noreferrer';row.append(link);}
        if(entry.sourceUrl){const link=element('a','','Source');link.href=entry.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';row.append(link);}
        rows.push(row);
      }
      if(!rows.length)rows.push(element('p','ol-design-library-empty','No credited elements yet. Graphics, stickers, photos and videos you add appear here with their licence.'));
      list.replaceChildren(...rows);
      const box=element('textarea','ol-design-library-credit-text');box.readOnly=true;box.value=text;box.setAttribute('aria-label','Credits text to paste into your stream or video description');box.hidden=!text;
      const copy=button('Copy credits'),card=button('Add credits card'),refreshButton=button('Refresh'),clear=button('Clear list'),back=button('Back to elements'),row=element('div','ol-design-library-credit-actions');
      copy.disabled=!text;card.disabled=!current.some(entry=>entry.license.credit);card.title='Add a credits card image to '+(options.dropTarget?'Preview':'Files');
      clear.disabled=!readLedger().length;clear.title='Start a new list. Elements still in your scenes or Files stay listed.';
      copy.addEventListener('click',async()=>{try{await global.navigator.clipboard.writeText(text);report('Credits copied. Paste them into your stream or video description.');}catch(_){box.focus?.();box.select?.();report('Copy is blocked here. The credits text is selected; press Ctrl+C.',true);}});
      card.addEventListener('click',async()=>{if(busy())return;try{const asset=await creditsCard(current,doc);await add(asset,'element',null,asset);}catch(error){report(error.message||'The credits card could not be made.',true);}});
      clear.addEventListener('click',()=>{if(busy())return;clearLedger();buildCredits();creditCount();report('The credits list was cleared. Elements still in your scenes or Files stay listed.');});
      refreshButton.addEventListener('click',buildCredits);back.addEventListener('click',()=>showCredits(false));
      row.append(copy,card,refreshButton,clear,back);
      const note=entries.length&&!current.length?'Nothing was added this session yet. Earlier entries are listed for reference and are not copied.':'Credits list the graphics, stickers, photos and videos you add, with their licences. CC BY works need a visible credit in your stream or video description.';
      credits.replaceChildren(element('p','ol-design-library-guidance',note),list,box,row);
      const again=focused&&row.children.find?.(child=>child.textContent===focused);
      if(again&&!again.disabled)again.focus?.();
    }
    function showCredits(open=!creditsOpen){
      if(closed||busy())return;const was=creditsOpen;creditsOpen=!!open;panel.dataset.view=creditsOpen?'credits':'browse';credits.hidden=!creditsOpen;creditsButton.setAttribute('aria-expanded',String(creditsOpen));
      if(creditsOpen){setSelected(null);collapseCover();buildCredits();report('Credits for elements added this session. Copy them into your description, or add a credits card.');
        const first=[...(credits.lastChild?.children||[])].find(child=>!child.disabled);first?.focus?.();}
      else{refresh();if(was)creditsButton.focus?.();}
      sync();
    }
    listen(insert,'click',()=>add());listen(background,'click',()=>add(selected,'background'));listen(cancel,'click',cancelTask);listen(creditsButton,'click',()=>showCredits());
    listen(uploadButton,'click',()=>uploadInput.click());
    listen(uploadInput,'change',async()=>{
      const files=Array.from(uploadInput.files||[]);uploadInput.value='';if(!files.length||busy()||closed)return;
      if(!catalogue){report('My Images is unavailable. Add a local Image source instead.',true);return;}
      if(files.length>20){report('Choose up to 20 images at a time.',true);return;}
      prepareController?.abort();prepareController=null;assetGeneration++;
      const controller=new global.AbortController();uploadController=controller;sync();let count=0,last=null;const errors=[];
      try{
        for(const [index,file] of files.entries()){
          if(controller.signal.aborted||closed)break;report((index+1)+' / '+files.length+' · Preparing '+file.name+'…');
          try{last=await catalogue.importFile(file,{signal:controller.signal});count++;}
          catch(error){if(controller.signal.aborted||error?.name==='AbortError')break;errors.push(file.name+': '+(error.message||String(error)));}
        }
      }finally{
        if(uploadController===controller)uploadController=null;if(!closed)refresh();
        if(!closed){
          const summary=controller.signal.aborted?'Upload cancelled. '+count+' already added image(s) kept.':count+' image(s) added.'+(errors.length?' '+errors.length+' could not be added. '+errors[0]:'');
          if(last&&!controller.signal.aborted){const preparation=setSelected(last),own=assetGeneration;await preparation;if(!closed&&own===assetGeneration)report(summary,!!errors.length);}
          else report(summary,!!errors.length);sync();
        }
      }
    });
    listen(remove,'click',async()=>{
      if(busy()||!selected||selected.kind!=='image'||!catalogue)return;
      const item=selected;setSelected(null);await catalogue.remove(item.id);if(!closed){refresh();report(item.name+' removed from My Images. Existing scene sources are kept.');}
    });
    if(catalogue){listeners.push(catalogue.subscribe(()=>{if(!closed&&source==='images')refresh();}));catalogue.ready.then(()=>{if(!closed&&source==='images')refresh();});}
    if(options.dropTarget){
      const target=options.dropTarget;
      const isOwned=event=>!!dragToken&&tokens.has(dragToken)&&Array.from(event.dataTransfer?.types||[]).includes(MIME);
      listen(target,'dragover',event=>{if(!isOwned(event)||busy())return;event.preventDefault();event.stopPropagation();event.dataTransfer.dropEffect='copy';target.classList.add('ol-design-drop-active');},true);
      listen(target,'dragleave',event=>{if(!target.contains(event.relatedTarget))target.classList.remove('ol-design-drop-active');},true);
      listen(target,'drop',event=>{
        const token=event.dataTransfer?.getData(MIME),item=tokens.get(token);if(!item||token!==dragToken||closed||busy())return;
        event.preventDefault();event.stopImmediatePropagation();target.classList.remove('ol-design-drop-active');tokens.delete(token);dragToken=null;
        const bounds=target.getBoundingClientRect();if(!(bounds.width>0&&bounds.height>0)){report('The canvas is not visible. Use Add or select Preview.',true);return;}
        add(item,'element',{x:Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width)),y:Math.max(0,Math.min(1,(event.clientY-bounds.top)/bounds.height))});
      },true);
    }
    let drag=null;
    listen(header,'pointerdown',event=>{if(event.button!==0||event.target.closest('button'))return;const box=panel.getBoundingClientRect();drag={x:event.clientX,y:event.clientY,left:box.left,top:box.top};header.setPointerCapture?.(event.pointerId);event.preventDefault();});
    listen(header,'pointermove',event=>{if(!drag)return;const box=panel.getBoundingClientRect();panel.style.right='auto';panel.style.left=Math.max(4,Math.min(global.innerWidth-box.width-4,drag.left+event.clientX-drag.x))+'px';panel.style.top=Math.max(4,Math.min(global.innerHeight-42,drag.top+event.clientY-drag.y))+'px';});
    listen(header,'pointerup',()=>{drag=null;});listen(header,'pointercancel',()=>{drag=null;});
    const api={close(){if(closed)return;cancelTask();closed=true;tokens.clear();dragToken=null;options.dropTarget?.classList.remove('ol-design-drop-active');listeners.forEach(fn=>fn());for(const url of urls)global.URL.revokeObjectURL(url);urls.clear();panel.remove();if(active===api)active=null;},cancel:cancelTask,element:panel};
    listen(close,'click',api.close);listen(panel,'keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(creditsOpen)showCredits(false);else api.close();}});
    panel.dataset.view='browse';active=api;refresh();input.focus({preventScroll:true});return api;
  }
  global.OpenLiveDesignLibrary=Object.freeze({open,local,search,featured,loadIcons,createAsset,sanitizeSVG,createSearchSession,collections:COLLECTIONS,licenses:LICENSES,
    credits:Object.freeze({list:creditList,read:readLedger,text:creditsText,entry:creditEntry,card:creditsCard})});
})(typeof window!=='undefined'?window:globalThis);
