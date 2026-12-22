-- Made-up companies on made-up addresses, for looking at the screens. No real data.
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
insert into people(id,user_id,email,name,phone,role) values('ana','00000000-0000-0000-0000-000000000003','ana@example.com','Ana Agent','(951) 555-0103','sales'),('ben','00000000-0000-0000-0000-000000000004','ben@example.com','Ben Agent','(951) 555-0104','sales');
insert into sales_agents(person,zips,start_place,start_lat,start_lng) values('ana','{928}','100 Sample Way, Corona, CA 92879',33.875,-117.566),('ben','{925}','',null,null) on conflict(person) do update set zips=excluded.zips,start_place=excluded.start_place,start_lat=excluded.start_lat,start_lng=excluded.start_lng;
insert into sales_agents(person,takes_leads,in_rotation) values('mark',false,false),('daniel',false,false) on conflict do nothing;
insert into sales_leads(company,contact,phone,email,address,btype,commercial,lat,lng,stage,follow_up,owner,owner_since,owner_until,owner_days,equipment,notes,diagnostics,diagnostic_rate,contract,contract_with,contract_until)
select n, c, ph, em, ad, bt, bt<>'House', 33.85+(i*37%50)/900.0, -117.6+(i*53%60)/900.0, st, case when i%3=0 then current_date-1 when i%3=1 then current_date else current_date+9 end, ow, case when ow is not null then now()-interval '4 days' end, case when ow is not null then now()+make_interval(days=>i+2) end, case when ow is not null then 30 end, eq, '', case when i%4=0 then 4 else 0 end, case when i%4=0 then 95 end, case when i=5 then 'has' else '' end, case when i=5 then 'Other Air Co' else '' end, case when i=5 then current_date+40 end
from (values
(1,'Sample Ridge Shopping Center','Pat Rivera','(951) 555-0111','pat@example.com','2100 Sample Ridge Ave, Corona, CA 92879','Shopping center','New','ana','8 rooftop units, 3 look old'),
(2,'Northgate Test Medical Plaza','Sam Lee','(951) 555-0112','sam@example.com','418 Test Medical Dr, Corona, CA 92882','Medical','Contacted','ana','4 package units'),
(3,'Harbor Sample Industrial Park','Leasing office','(951) 555-0113','','7700 Harbor Test Rd, Norco, CA 92860','Industrial','New',null,''),
(4,'Vista Example Office Suites','Chris Dale','(951) 555-0114','chris@example.com','55 Vista Example Ct, Riverside, CA 92503','Office','Estimate sent','ben','6 split systems'),
(5,'Example Family Fitness','Front desk','(951) 555-0115','gym@example.com','1212 Example Gym Blvd, Corona, CA 92881','Gym','Visual assessment','ana','2 large rooftop units'),
(6,'Test Kitchen Grill','Robin Shaw','(951) 555-0116','','90 Test Kitchen Ln, Corona, CA 92882','Restaurant','New',null,'Kitchen exhaust fan'),
(7,'Sample Self Storage','Manager','(951) 555-0117','store@example.com','3300 Sample Storage St, Eastvale, CA 92880','Warehouse','Contacted','ben',''),
(8,'Example Charter School','Alex Kim','(951) 555-0118','alex@example.com','640 Example School Rd, Riverside, CA 92505','School','New',null,''),
(9,'Lakeside Sample Hotel','Jordan Fox','(951) 555-0119','jordan@example.com','15 Lakeside Sample Dr, Lake Elsinore, CA 92530','Hotel','Won','ana','22 PTAC units, 1 chiller'),
(10,'Test Lane Residence','Homeowner','(951) 555-0120','','12 Test Lane, Corona, CA 92882','House','New',null,'')) v(i,n,c,ph,em,ad,bt,st,ow,eq);
do $$ declare a uuid; b uuid; begin
 select id into a from sales_leads where company like 'Sample Ridge%'; select id into b from sales_leads where company like 'Northgate%';
 insert into sales_consents(lead,channel,purpose,address,source,evidence,by) select id,'sms','marketing',phone_e164,'manual','Signed the sheet at the front desk','ana' from sales_leads where id in(a,b);
 insert into sales_messages(lead,channel,dir,status,kind,to_addr,from_addr,body,by,created_at,sent_at,read_at,subject) values
  (a,'form','in','received','system',null,'pat@example.com','Service: Commercial HVAC repair'||chr(10)||'Two units on the north side are not cooling.',null,now()-interval '3 days',null,now(),'Quote request'),
  (a,'sms','out','delivered','manual','+19515550111',null,'Hi Pat, this is Ana with Dunham HVAC about your request. When is a good time to call?','ana',now()-interval '2 days',now()-interval '2 days',null,''),
  (a,'sms','in','received','manual',null,'+19515550111','Tomorrow after 2 works. Can someone look at the roof too?',null,now()-interval '3 hours',null,null,''),
  (b,'email','out','sent','manual','sam@example.com',null,'Hi Sam,'||chr(10)||chr(10)||'Sending over what we talked about.','ana',now()-interval '1 day',now()-interval '1 day',null,'Your four package units');
 insert into sales_messages(lead,channel,dir,status,kind,to_addr,body,class,created_at) values(a,'sms','out','draft','ai','+19515550111','Hi Pat, yes, we can look at the roof while we are there. Does 2:30 tomorrow work?','booking',now()-interval '2 hours');
 insert into sales_calls(lead,by,outcome,note,seconds,at) values(b,'ana','talked','Asked for a walk of the roof',312,now()-interval '30 hours'),(a,'ana','voicemail','',22,now()-interval '50 hours');
 insert into sales_appts(lead,who,at,mins,kind,note,by) values(b,'ana',date_trunc('hour',now())+interval '27 hours',60,'visit','Roof walk','ana');
 insert into sales_submissions(form,hash,data,status,why) values('contact','h1','{"name":"SEO Growth","email":"seo@example.com","text":"We can get you to page one of search"}','spam','selling something');
end $$;
